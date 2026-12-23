"use client";

import { useEffect, useMemo, useState } from "react";
import {
  useTrades,
  type Trade,
} from "../context/TradesContext";
import {
  DEFAULT_COMMISSION,
  describeCommission,
  hasCommission,
  loadCommissionSettings,
  type CommissionSettings,
} from "../../lib/commissionSettings";
import { isPaperTrade, PAPER_ACCOUNT } from "../../lib/accountView";
import { riskFromStop } from "../../lib/risk";
import { useSchwabStatus } from "../../lib/schwab/useSchwabStatus";

type BrokerType = "DAS" | "IBKR" | "Thinkorswim" | "Schwab" | "Alpaca";
type Side = "Buy" | "Sell";
type Direction = "Long" | "Short";

type Execution = {
  id: string;
  date: string;
  symbol: string;
  side: Side;
  quantity: number;
  price: number;
  broker: BrokerType;
  account: string;
  route: string;
  commission: number;
  fees: number;
  orderId: string;
  originalIndex: number;
  // Contract size: 1 for stocks, usually 100 for options.
  multiplier?: number;
  // From brokers that report it (Schwab): whether this execution opened
  // or closed a position. Prevents a lone closing order from being read
  // as a brand-new position.
  positionEffect?: "OPENING" | "CLOSING" | "";
  // Planned stop price, from an optional "Stop" column on the opening row.
  stop?: number;
};

type BuiltTrade = Trade & {
  entryDate: string;
  exitDate: string;
  direction: Direction;
  grossProfit: number;
  commission: number;
  fees: number;
  sourceKey: string;
  broker: BrokerType;
  account: string;
  route: string;
  source: string;
  open: boolean;
};

type ParseResult = {
  executions: Execution[];
  warnings: string[];
  skippedRows: number;
};

type Position = {
  symbol: string;
  account: string;
  broker: BrokerType;
  direction: Direction;
  quantity: number;
  entryQuantity: number;
  entryValue: number;
  exitValue: number;
  closedQuantity: number;
  averageEntry: number;
  grossProfit: number;
  commission: number;
  fees: number;
  entryDate: string;
  exitDate: string;
  route: string;
  executionIds: string[];
  multiplier: number;
  stop?: number;
};

function numberValue(value: unknown): number {
  const raw = String(value ?? "").trim();

  if (!raw) return 0;

  const negative =
    raw.startsWith("(") && raw.endsWith(")");

  const cleaned = raw.replace(/[$,()]/g, "");

  const result = Number(cleaned);

  if (!Number.isFinite(result)) return 0;

  return negative ? -result : result;
}

/** "2026-12-17T09:30:12" -> "12/17 09:30" (already New York time). */
function previewTime(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value || "");
  if (!match) return value || "";
  return `${match[2]}/${match[3]}/${match[1].slice(2)}${match[4] ? ` ${match[4]}:${match[5]}` : ""}`;
}

function money(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function normalizeHeader(value: string): string {
  return value
    .replace(/\uFEFF/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function getValue(
  row: Record<string, string>,
  names: string[]
): string {
  for (const name of names) {
    const value = row[normalizeHeader(name)];

    if (value !== undefined && value !== "") {
      return value;
    }
  }

  return "";
}

function normalizeSide(value: unknown): Side | null {
  const full = String(value ?? "")
    .trim()
    .toUpperCase();

  // DAS option rows read "B Open", "S Open", "B Close", "S Close".
  const side = /^(B|S|SS)\s+(OPEN|CLOSE)$/.test(full)
    ? full.split(/\s+/)[0]
    : full;

  if (
    side === "B" ||
    side === "BUY" ||
    side === "BOT" ||
    side.includes("BUY")
  ) {
    return "Buy";
  }

  if (
    side === "S" ||
    side === "SS" ||
    side === "SELL" ||
    side === "SLD" ||
    side.includes("SELL")
  ) {
    return "Sell";
  }

  return null;
}

/** "OPENING"/"CLOSING" from sides like "B Open" or "Sell to Close". */
function sideEffect(value: unknown): "OPENING" | "CLOSING" | "" {
  const side = String(value ?? "").toUpperCase();
  if (/\bCLOSE\b/.test(side)) return "CLOSING";
  if (/\bOPEN\b/.test(side)) return "OPENING";
  return "";
}

/**
 * DAS option symbols: +ROOT ^|* YEAR MONTH DAY STRIKE, e.g. +AMD^H1F530.
 * '^' = call, '*' = put. Year: 0-9 = 2010-2019, A = 2020, B = 2021, ...
 * Month: 1-9, A-C (Oct-Dec). Day: 1-9, A = 10 ... V = 31.
 * Returns the same readable name the Schwab import uses
 * ("AMD 01/15/27 530C"), or null if the symbol is not a DAS option.
 */
function decodeDasOption(symbol: string): string | null {
  const match = symbol
    .trim()
    .toUpperCase()
    .match(
      /^\+([A-Z0-9.]+)([\^*])([0-9A-Z])([0-9A-C])([0-9A-V])(\d+(?:\.\d+)?)$/
    );

  if (!match) return null;

  const [, root, kind, y, m, d, strikeText] = match;
  const code = (char: string) =>
    /\d/.test(char) ? Number(char) : char.charCodeAt(0) - 55; // A = 10

  const year = 2010 + code(y);
  const month = code(m);
  const day = code(d);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const pad = (value: number) => String(value).padStart(2, "0");
  const strike = Number(Number(strikeText).toFixed(3)).toString();

  return `${root} ${pad(month)}/${pad(day)}/${String(year).slice(2)} ${strike}${
    kind === "^" ? "C" : "P"
  }`;
}

/** True for option names like "AMD 01/15/27 530C". */
function isOptionName(symbol: string): boolean {
  return /\s\d{2}\/\d{2}\/\d{2}\s[\d.]+[CP]$/.test(symbol);
}

function detectSeparator(text: string): string {
  const firstLine = text.split(/\r?\n/)[0] || "";

  const candidates = [",", "\t", ";"];

  let best = ",";
  let bestCount = -1;

  for (const separator of candidates) {
    const count = firstLine.split(separator).length - 1;

    if (count > bestCount) {
      bestCount = count;
      best = separator;
    }
  }

  return best;
}

function parseDelimited(
  text: string,
  separator: string
): string[][] {
  const rows: string[][] = [];

  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const next = text[i + 1];

    if (char === '"') {
      if (quoted && next === '"') {
        field += '"';
        i++;
      } else {
        quoted = !quoted;
      }

      continue;
    }

    if (char === separator && !quoted) {
      row.push(field.trim());
      field = "";
      continue;
    }

    if (
      (char === "\n" || char === "\r") &&
      !quoted
    ) {
      if (char === "\r" && next === "\n") {
        i++;
      }

      row.push(field.trim());

      if (row.some((value) => value !== "")) {
        rows.push(row);
      }

      row = [];
      field = "";
      continue;
    }

    field += char;
  }

  row.push(field.trim());

  if (row.some((value) => value !== "")) {
    rows.push(row);
  }

  return rows;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T12:00:00`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.getFullYear() === Number(value.slice(0, 4)) &&
    date.getMonth() + 1 === Number(value.slice(5, 7)) &&
    date.getDate() === Number(value.slice(8, 10))
  );
}

/**
 * The current trading day in New York (market time) as YYYY-MM-DD.
 * DAS exports only the current trading day, so this is almost always the
 * right date. A new day starts at 4:00 a.m. New York time (pre-market), so
 * a late-evening import on the West Coast still gets that day's date.
 * Weekends roll back to Friday.
 */
function defaultTradingDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value || "";

  const date = new Date(
    Number(get("year")),
    Number(get("month")) - 1,
    Number(get("day")),
    12
  );

  if (Number(get("hour")) < 4) {
    date.setDate(date.getDate() - 1);
  }

  // Roll Saturday/Sunday back to Friday.
  while (date.getDay() === 0 || date.getDay() === 6) {
    date.setDate(date.getDate() - 1);
  }

  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");

  return `${yyyy}-${mm}-${dd}`;
}

function localDateTime(
  date: string,
  time: string
): string {
  const cleaned = String(time || "00:00:00")
    .trim()
    .split(" ")[0];

  const match = cleaned.match(
    /^(\d{1,2}):(\d{2})(?::(\d{2}))?/
  );

  if (!match) {
    return `${date}T00:00:00`;
  }

  const hh = match[1].padStart(2, "0");
  const mm = match[2];
  const ss = match[3] || "00";

  return `${date}T${hh}:${mm}:${ss}`;
}

function parseOtherDate(
  value: string,
  fallbackDate: string
): string {
  const raw = value.trim();

  if (!raw) {
    return `${fallbackDate}T00:00:00`;
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const date = raw.slice(0, 10);

    if (validDate(date)) {
      const timeMatch = raw.match(
        /(\d{1,2}):(\d{2})(?::(\d{2}))?/
      );

      if (timeMatch) {
        return localDateTime(
          date,
          timeMatch[0]
        );
      }

      return `${date}T00:00:00`;
    }
  }

  if (/^\d{1,2}:\d{2}/.test(raw)) {
    return localDateTime(fallbackDate, raw);
  }

  const parsed = new Date(raw);

  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");

    return localDateTime(
      `${yyyy}-${mm}-${dd}`,
      `${String(parsed.getHours()).padStart(2, "0")}:` +
        `${String(parsed.getMinutes()).padStart(2, "0")}:` +
        `${String(parsed.getSeconds()).padStart(2, "0")}`
    );
  }

  return `${fallbackDate}T00:00:00`;
}

function stableHash(value: string): string {
  let hash = 2166136261;

  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
}

function executionIdentity(
  execution: Execution
): string {
  return [
    execution.date,
    execution.symbol,
    execution.side,
    execution.quantity,
    execution.price,
    execution.account,
    execution.orderId,
    execution.originalIndex,
  ].join("|");
}

function tradeIdentity(trade: Trade): string {
  return [
    String(trade.broker || "").trim().toUpperCase(),
    String(trade.account || "").trim().toUpperCase(),
    String(trade.date || "").slice(0, 19),
    String(trade.symbol || "").trim().toUpperCase(),
    String(trade.direction || trade.side || "")
      .trim()
      .toUpperCase(),
    numberValue(trade.quantity),
    numberValue(trade.entry).toFixed(4),
    numberValue(trade.exit).toFixed(4),
    numberValue(trade.profit).toFixed(2),
    Boolean(trade.open),
  ].join("|");
}

/**
 * DAS rows: use the file's own date when it has one (a Date column, or a
 * Time value such as "12/16/2026 09:31:02"); otherwise combine the Time
 * with the selected trading date.
 */
function dasDateTime(
  row: Record<string, string>,
  tradingDate: string
): string {
  const time = getValue(row, ["Time"]);
  const dateColumn = getValue(row, ["Date", "Trade Date"]);

  if (dateColumn) {
    const day = parseOtherDate(dateColumn, tradingDate).slice(0, 10);
    return localDateTime(day, time || "00:00:00");
  }

  if (/\d{1,4}[/-]\d{1,2}[/-]\d{1,4}/.test(time)) {
    return parseOtherDate(time, tradingDate);
  }

  return localDateTime(tradingDate, time);
}

/** YYYY-MM-DD shifted by a number of days. */
function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Looser match used only against trades from a DIFFERENT source (e.g. the
 * same trade imported once from a DAS file and once from Schwab). Account
 * names and exact times differ between sources, so compare the trading day,
 * symbol, direction, size and prices. Practice and real trades never match.
 */
function crossSourceIdentity(trade: Trade): string {
  return [
    isPaperTrade(trade) ? "PAPER" : "REAL",
    String(trade.date || "").slice(0, 10),
    String(trade.symbol || "").trim().toUpperCase(),
    String(trade.direction || trade.side || "").trim().toUpperCase(),
    numberValue(trade.quantity),
    numberValue(trade.entry).toFixed(2),
    numberValue(trade.exit).toFixed(2),
  ].join("|");
}

function parseExecutions(
  text: string,
  broker: BrokerType,
  tradingDate: string
): ParseResult {
  const warnings: string[] = [];
  const executions: Execution[] = [];

  let skippedRows = 0;

  const separator = detectSeparator(text);
  const rows = parseDelimited(text, separator);

  if (rows.length < 2) {
    return {
      executions: [],
      warnings: ["The file contains no execution rows."],
      skippedRows: 0,
    };
  }

  const headers = rows[0].map(normalizeHeader);

  // Each required column, with the other names it may appear under.
  const required: [string, string[]][] =
    broker === "DAS"
      ? [
          ["Time", ["Time"]],
          ["Symbol", ["Symbol", "Symb"]],
          ["Side", ["Side"]],
          ["Price", ["Price"]],
          ["Qty", ["Qty", "Quantity", "Shares"]],
        ]
      : [["Symbol", ["Symbol", "Symb", "Ticker"]]];

  const missing = required
    .filter(
      ([, names]) =>
        !names.some((name) =>
          headers.includes(normalizeHeader(name))
        )
    )
    .map(([label]) => label);

  if (missing.length > 0) {
    return {
      executions: [],
      warnings: [
        `Missing required columns: ${missing.join(", ")}.`,
      ],
      skippedRows: rows.length - 1,
    };
  }

  rows.slice(1).forEach((values, index) => {
    const row: Record<string, string> = {};

    headers.forEach((header, column) => {
      row[header] = values[column] || "";
    });

    const rawSide = getValue(row, [
      "Side",
      "Action",
      "Buy/Sell",
    ]);

    const side = normalizeSide(rawSide);

    let symbol = getValue(row, [
      "Symbol",
      "Symb",
      "Ticker",
      "Underlying",
      "Instrument",
    ])
      .trim()
      .toUpperCase();

    const quantity = numberValue(
      getValue(row, [
        "Qty",
        "Quantity",
        "Shares",
      ])
    );

    const price = numberValue(
      getValue(row, [
        "Price",
        "Avg Price",
        "Execution Price",
      ])
    );

    let multiplier = 1;

    if (symbol.startsWith("+")) {
      const optionName = decodeDasOption(symbol);

      if (!optionName) {
        warnings.push(
          `Option symbol "${symbol}" could not be read and was skipped.`
        );
        skippedRows++;
        return;
      }

      symbol = optionName;
      multiplier = 100;
    }

    if (
      !side ||
      !symbol ||
      quantity <= 0 ||
      price <= 0
    ) {
      skippedRows++;
      return;
    }

    const rawDate =
      broker === "DAS"
        ? dasDateTime(row, tradingDate)
        : parseOtherDate(
            getValue(row, [
              "Date/Time",
              "Date Time",
              "Execution Time",
              "Trade Date",
              "Date",
              "Time",
            ]),
            tradingDate
          );

    const account =
      getValue(row, [
        "Account",
        "Acct",
        "Account Number",
      ]) || (broker === "Alpaca" ? PAPER_ACCOUNT : "DEFAULT");

    const orderId = getValue(row, [
      "Cloid",
      "Order ID",
      "OrderId",
      "Execution ID",
    ]);

    const execution: Execution = {
      id: "",
      date: rawDate,
      symbol,
      side,
      quantity,
      price,
      broker,
      account,
      route: getValue(row, ["Route"]),
      commission: numberValue(
        getValue(row, [
          "Commission",
          "Commissions",
        ])
      ),
      fees: numberValue(
        getValue(row, [
          "Fees",
          "Fee",
          "ECN",
          "ECN Fees",
        ])
      ),
      orderId,
      originalIndex: index,
      multiplier,
      positionEffect: sideEffect(rawSide),
      stop:
        numberValue(getValue(row, ["Stop", "Stop Price"])) || undefined,
    };

    execution.id = stableHash(
      executionIdentity(execution)
    );

    executions.push(execution);
  });

  if (skippedRows > 0) {
    warnings.push(
      `${skippedRows} execution row(s) were skipped because required values were missing or invalid.`
    );
  }

  return {
    executions,
    warnings,
    skippedRows,
  };
}

function createPosition(
  execution: Execution,
  direction: Direction,
  quantity: number,
  allocatedCommission: number,
  allocatedFees: number
): Position {
  return {
    symbol: execution.symbol,
    account: execution.account,
    broker: execution.broker,
    direction,
    quantity,
    entryQuantity: quantity,
    entryValue: quantity * execution.price,
    exitValue: 0,
    closedQuantity: 0,
    averageEntry: execution.price,
    grossProfit: 0,
    commission: allocatedCommission,
    fees: allocatedFees,
    entryDate: execution.date,
    exitDate: "",
    route: execution.route,
    executionIds: [execution.id],
    stop: execution.stop,
    multiplier:
      execution.multiplier && execution.multiplier > 0
        ? execution.multiplier
        : 1,
  };
}

function buildTrades(
  executions: Execution[],
  options: { multiDay?: boolean } = {}
): {
  trades: BuiltTrade[];
  warnings: string[];
} {
  const trades: BuiltTrade[] = [];
  const warnings: string[] = [];

  // Contracts/symbols where a closing execution had no opening in range:
  // their trades would be incomplete, so they are held back.
  const incomplete = new Set<string>();

  const sorted = [...executions].sort((a, b) => {
    const time = a.date.localeCompare(b.date);

    if (time !== 0) return time;

    return a.originalIndex - b.originalIndex;
  });

  const groups = new Map<string, Execution[]>();

  for (const execution of sorted) {
    // Day-by-day for file imports; across the whole range for broker
    // imports, so positions held overnight are matched correctly.
    const key = [
      execution.broker,
      execution.account,
      execution.symbol,
      options.multiDay ? "" : execution.date.slice(0, 10),
    ].join("|");

    const group = groups.get(key) || [];
    group.push(execution);
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    let position: Position | null = null;

    function finishPosition(open: boolean) {
      if (!position) return;

      const p = position;

      const entry =
        p.entryQuantity > 0
          ? p.entryValue / p.entryQuantity
          : 0;

      const exit =
        p.closedQuantity > 0
          ? p.exitValue / p.closedQuantity
          : 0;

      const netProfit =
        p.grossProfit - p.commission - p.fees;

      const identity = [
        p.broker,
        p.account,
        p.symbol,
        p.direction,
        p.entryDate,
        p.exitDate,
        p.entryQuantity,
        ...p.executionIds,
      ].join("|");

      const sourceKey =
        `edgelog-import-${stableHash(identity)}`;

      // A stop on the wrong side of the entry is not a planned risk.
      const stop =
        p.stop &&
        p.stop > 0 &&
        (p.direction === "Long" ? p.stop < entry : p.stop > entry)
          ? p.stop
          : undefined;

      trades.push({
        id: sourceKey,
        sourceKey,
        date: p.entryDate,
        entryDate: p.entryDate,
        exitDate: open ? "" : p.exitDate,
        symbol: p.symbol,
        side:
          p.direction === "Long" ? "Buy" : "Sell",
        direction: p.direction,
        quantity: p.entryQuantity,
        entry,
        exit,
        profit: Number(netProfit.toFixed(2)),
        grossProfit: Number(
          p.grossProfit.toFixed(2)
        ),
        commission: Number(
          p.commission.toFixed(2)
        ),
        fees: Number(p.fees.toFixed(2)),
        risk: stop
          ? riskFromStop(
              { symbol: p.symbol, entry, quantity: p.entryQuantity },
              stop
            )
          : 0,
        stop,
        strategy: "IMPORT",
        broker: p.broker,
        account: p.account,
        route: p.route,
        source: "BUILT_FROM_EXECUTIONS",
        open,
      });

      if (open) {
        warnings.push(
          `${p.symbol}: ${p.direction} position remains open with ${p.quantity} ${
            p.multiplier > 1 ? "contract(s)" : "share(s)"
          }.`
        );
      }

      position = null;
    }

    for (const execution of group) {
      let remaining = execution.quantity;

      const signed =
        execution.side === "Buy" ? 1 : -1;

      while (remaining > 0) {
        if (!position) {
          if (execution.positionEffect === "CLOSING") {
            incomplete.add(
              `${execution.broker}|${execution.account}|${execution.symbol}`
            );
            warnings.push(
              options.multiDay
                ? `${execution.symbol}: a closing ${execution.side.toLowerCase()} on ${execution.date.slice(
                    0,
                    10
                  )} was skipped because its opening is older than the selected dates. Choose a longer look-back to import it.`
                : `${execution.symbol}: a closing ${execution.side.toLowerCase()} was skipped because its opening is not in this file (DAS files contain one day). Import this position with Schwab (automatic), which matches positions across days.`
            );
            break;
          }

          const direction: Direction =
            signed > 0 ? "Long" : "Short";

          const fraction =
            remaining / execution.quantity;

          position = createPosition(
            execution,
            direction,
            remaining,
            execution.commission * fraction,
            execution.fees * fraction
          );

          remaining = 0;
          continue;
        }

        const positionSign =
          position.direction === "Long" ? 1 : -1;

        if (positionSign === signed) {
          const fraction =
            remaining / execution.quantity;

          position.entryValue +=
            remaining * execution.price;

          position.entryQuantity += remaining;

          // Average cost of the shares still held. Shares already sold must
          // not count again, or the profit is wrong after selling part of a
          // position and then adding to it.
          position.averageEntry =
            (position.averageEntry * position.quantity +
              execution.price * remaining) /
            (position.quantity + remaining);

          position.quantity += remaining;

          position.commission +=
            execution.commission * fraction;

          position.fees +=
            execution.fees * fraction;

          position.executionIds.push(execution.id);

          remaining = 0;
          continue;
        }

        const closingQuantity = Math.min(
          position.quantity,
          remaining
        );

        const fraction =
          closingQuantity / execution.quantity;

        const pnlPerShare =
          position.direction === "Long"
            ? execution.price - position.averageEntry
            : position.averageEntry - execution.price;

        position.grossProfit +=
          pnlPerShare *
          closingQuantity *
          position.multiplier;

        position.exitValue +=
          execution.price * closingQuantity;

        position.closedQuantity += closingQuantity;

        position.quantity -= closingQuantity;

        position.commission +=
          execution.commission * fraction;

        position.fees +=
          execution.fees * fraction;

        position.exitDate = execution.date;
        position.executionIds.push(execution.id);

        remaining -= closingQuantity;

        if (position.quantity === 0) {
          finishPosition(false);
        }
      }
    }

    if (position) {
      finishPosition(true);
    }
  }

  if (incomplete.size) {
    const held = trades.filter((trade) =>
      incomplete.has(`${trade.broker}|${trade.account}|${trade.symbol}`)
    );

    if (held.length) {
      warnings.push(
        `${held.length} trade(s) held back because part of the position was opened ${
          options.multiDay ? "before the selected dates" : "on another day"
        }: ${[...new Set(held.map((trade) => trade.symbol))].join(", ")}. ${
          options.multiDay
            ? "Choose a longer look-back to import them correctly."
            : "Import them with Schwab (automatic), which matches positions across days."
        }`
      );
    }

    return {
      trades: trades.filter(
        (trade) =>
          !incomplete.has(`${trade.broker}|${trade.account}|${trade.symbol}`)
      ),
      warnings,
    };
  }

  return {
    trades,
    warnings,
  };
}

export default function CSVImport() {
  const { allTrades: trades, addTrades, reviewTrade, setView, storageLoaded, syncing } = useTrades();

  const [commission, setCommission] =
    useState<CommissionSettings>(DEFAULT_COMMISSION);

  const { status: schwabStatus } = useSchwabStatus();
  const [schwabLoading, setSchwabLoading] = useState(false);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  // Schwab imports a date range so positions held overnight are matched.
  const [schwabLookbackDays, setSchwabLookbackDays] = useState(30);

  useEffect(() => {
    let cancelled = false;

    loadCommissionSettings()
      .then((settings) => {
        if (!cancelled) setCommission(settings);
      })
      .catch(() => {
        // Keep $0 if settings can't be read; the preview says so.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const [brokerType, setBrokerType] =
    useState<BrokerType>("DAS");

  const [tradingDate, setTradingDate] =
    useState(() => defaultTradingDate());

  const [fileName, setFileName] = useState("");

  const [previewTrades, setPreviewTrades] =
    useState<BuiltTrade[]>([]);

  const [executionCount, setExecutionCount] =
    useState(0);

  const [skippedRows, setSkippedRows] =
    useState(0);

  const [warnings, setWarnings] =
    useState<string[]>([]);

  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewReady, setPreviewReady] =
    useState(false);

  const duplicateAnalysis = useMemo(() => {
    const existingSourceKeys = new Set(
      trades
        .map((trade) => trade.sourceKey)
        .filter(Boolean)
    );

    const existingTradeKeys = new Set(
      trades.map(tradeIdentity)
    );

    const seenSourceKeys = new Set<string>();

    const seenTradeKeys = new Set<string>();

    // Same trade already imported from another source (e.g. DAS vs Schwab).
    const otherSourceKeys = new Map<string, Set<string>>();

    for (const existing of trades) {
      const broker = String(existing.broker || "").toUpperCase();
      const key = crossSourceIdentity(existing);
      const brokers = otherSourceKeys.get(key) || new Set<string>();
      brokers.add(broker);
      otherSourceKeys.set(key, brokers);
    }

    const newTrades: BuiltTrade[] = [];

    // Already imported without a stop, and this file has one.
    const missingStops: { saved: Trade; stop: number }[] = [];

    let duplicateCount = 0;
    let crossSourceCount = 0;

    for (const trade of previewTrades) {
      const sourceKey = trade.sourceKey;

      const fingerprint = tradeIdentity(trade);

      const brokers = otherSourceKeys.get(crossSourceIdentity(trade));
      const fromOtherSource = Boolean(
        brokers &&
          [...brokers].some(
            (broker) => broker !== String(trade.broker || "").toUpperCase()
          )
      );

      if (
        existingSourceKeys.has(sourceKey) ||
        existingTradeKeys.has(fingerprint) ||
        seenSourceKeys.has(sourceKey) ||
        seenTradeKeys.has(fingerprint) ||
        fromOtherSource
      ) {
        duplicateCount++;
        if (fromOtherSource) crossSourceCount++;

        if (trade.stop && !seenSourceKeys.has(sourceKey)) {
          const saved = trades.find(
            (item) =>
              item.sourceKey === sourceKey ||
              tradeIdentity(item) === fingerprint
          );
          if (saved && !saved.stop && !(Number(saved.risk) > 0)) {
            missingStops.push({ saved, stop: trade.stop });
          }
        }
        seenSourceKeys.add(sourceKey);
        continue;
      }

      seenSourceKeys.add(sourceKey);
      seenTradeKeys.add(fingerprint);

      newTrades.push(trade);
    }

    return {
      newTrades,
      duplicateCount,
      crossSourceCount,
      missingStops,
    };
  }, [previewTrades, trades]);

  const totalFees = useMemo(
    () =>
      previewTrades.reduce(
        (sum, trade) => sum + (trade.commission || 0) + (trade.fees || 0),
        0
      ),
    [previewTrades]
  );

  const totalPnL = useMemo(
    () =>
      previewTrades.reduce(
        (sum, trade) => sum + trade.profit,
        0
      ),
    [previewTrades]
  );

  function resetPreview() {
    setPreviewTrades([]);
    setExecutionCount(0);
    setSkippedRows(0);
    setWarnings([]);
    setFileName("");
    setMessage("");
    setPreviewReady(false);
  }

  /**
   * Builds the preview from executions (from a file or from Schwab).
   * `brokerCosts` = the source reports real commissions/fees (Schwab), so the
   * Settings rate is not applied.
   */
  function showPreview(
    parsed: ParseResult,
    brokerCosts: boolean
  ) {
    // Broker imports (Schwab) cover a date range: match positions across
    // days and save only finished trades.
    const multiDay = brokerCosts;
    const commissionNotes: string[] = [];

    if (brokerCosts) {
      commissionNotes.push(
        "Commissions and fees come from Schwab (exact amounts per execution)."
      );
    } else if (brokerType === "Alpaca") {
      commissionNotes.push(
        "Alpaca charges no commission on stock trades, so none is applied."
      );
    } else {
      // Files without their own commission (DAS exports) use the rate
      // saved in Settings > Commissions & Fees.
      const fileHasCosts = parsed.executions.some(
        (execution) =>
          execution.commission !== 0 || execution.fees !== 0
      );

      if (!fileHasCosts && parsed.executions.length > 0) {
        if (hasCommission(commission)) {
          for (const execution of parsed.executions) {
            const isOption = (execution.multiplier || 1) > 1;
            execution.commission =
              execution.quantity *
                (isOption
                  ? commission.perContract
                  : commission.perShare) +
              commission.perOrder;
          }

          commissionNotes.push(
            `Commission from Settings applied: ${describeCommission(
              commission
            )}. Change it in Settings > Commissions & Fees.`
          );
        } else {
          commissionNotes.push(
            "No commission applied ($0 in Settings > Commissions & Fees). Regulatory fees on sells and short-borrow fees are not included."
          );
        }
      }
    }

    const built = buildTrades(parsed.executions, { multiDay });

    let builtTrades = built.trades;
    let builtWarnings = built.warnings;
    const openNotes: string[] = [];

    if (!multiDay) {
      // A file covers one day: an option position still open at the end
      // of it cannot be completed from DAS files, so it is not saved.
      const openOptions = builtTrades.filter(
        (trade) => trade.open && isOptionName(String(trade.symbol))
      );

      if (openOptions.length) {
        builtTrades = builtTrades.filter(
          (trade) => !(trade.open && isOptionName(String(trade.symbol)))
        );
        builtWarnings = builtWarnings.filter(
          (warning) =>
            !openOptions.some((trade) =>
              warning.startsWith(`${trade.symbol}: `)
            )
        );
        openNotes.push(
          `${openOptions.length} option position(s) still open at the end of this file and not imported: ${openOptions
            .map((trade) => `${trade.symbol} (${trade.direction})`)
            .join(", ")}. Once closed, import them with Schwab (automatic), which matches positions held overnight.`
        );
      }
    }

    if (multiDay || brokerType === "Alpaca") {
      const stillOpen = builtTrades.filter((trade) => trade.open);
      builtTrades = builtTrades.filter((trade) => !trade.open);
      builtWarnings = builtWarnings.filter(
        (warning) => !warning.includes("position remains open")
      );

      if (stillOpen.length) {
        openNotes.push(
          `${stillOpen.length} position(s) still open and not imported yet: ${stillOpen
            .map((trade) => `${trade.symbol} (${trade.direction})`)
            .join(", ")}. They will be imported once they are closed.`
        );
      }
    }

    setExecutionCount(parsed.executions.length);
    setSkippedRows(parsed.skippedRows);

    setWarnings([
      ...commissionNotes,
      ...openNotes,
      ...parsed.warnings,
      ...builtWarnings,
    ]);

    setPreviewTrades(builtTrades);

    setPreviewReady(true);

    if (!builtTrades.length) {
      setMessage(
        multiDay
          ? "No finished trades to import in this date range."
          : "No valid trades could be built from these executions."
      );
    } else {
      setMessage(
        "Preview generated. No trades have been saved."
      );
    }
  }

  async function handleFile(file: File) {
    resetPreview();

    setFileName(file.name);

    if (!validDate(tradingDate)) {
      setMessage(
        "Please select a valid trading date before uploading the CSV."
      );
      return;
    }

    try {
      const text = await file.text();

      const parsed = parseExecutions(
        text,
        brokerType,
        tradingDate
      );

      showPreview(parsed, false);
    } catch (error) {
      console.error("CSV parsing failed:", error);

      setMessage(
        "Unable to read this CSV file. No trades were saved."
      );
    }
  }

  async function handleSchwabImport() {
    resetPreview();
    setNeedsReconnect(false);

    if (!validDate(tradingDate)) {
      setMessage("Please select a valid trading date first.");
      return;
    }

    const fromDate = shiftDate(tradingDate, -schwabLookbackDays);

    setSchwabLoading(true);
    setMessage(
      `Reading your Schwab trades from ${fromDate} to ${tradingDate}...`
    );

    try {
      const response = await fetch("/api/schwab/executions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: fromDate, to: tradingDate }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        executions?: {
          activityId: string;
          orderId: string;
          date: string;
          symbol: string;
          assetType: "STOCK" | "OPTION";
          side: Side;
          quantity: number;
          price: number;
          multiplier: number;
          positionEffect: "OPENING" | "CLOSING" | "";
          account: string;
          commission: number;
          fees: number;
          event: "TRADE" | "EXPIRATION" | "ASSIGNMENT";
        }[];
        skipped?: number;
        error?: string;
        reconnect?: boolean;
      };

      if (!response.ok || !data.executions) {
        setNeedsReconnect(Boolean(data.reconnect));
        setMessage(data.error || "Could not read trades from Schwab.");
        return;
      }

      const executions: Execution[] = data.executions.map(
        (item, index) => ({
          id: stableHash(`schwab|${item.activityId}`),
          date: item.date,
          symbol: item.symbol,
          side: item.side,
          quantity: item.quantity,
          price: item.price,
          broker: "Schwab",
          account: item.account,
          route: "",
          commission: item.commission,
          fees: item.fees,
          orderId: item.orderId,
          originalIndex: index,
          multiplier: item.multiplier || 1,
          positionEffect: item.positionEffect,
        })
      );

      const warnings: string[] = [];

      if (data.skipped) {
        warnings.push(
          `${data.skipped} Schwab item(s) were skipped (futures, bonds, funds or other non-stock, non-option assets).`
        );
      }

      for (const item of data.executions) {
        if (item.event === "EXPIRATION") {
          warnings.push(
            `${item.symbol}: expired on ${item.date.slice(0, 10)} (closed at $0).`
          );
        } else if (item.event === "ASSIGNMENT" && item.assetType === "OPTION") {
          warnings.push(
            `${item.symbol}: assigned/exercised on ${item.date.slice(0, 10)}. The option is closed at $0 and the stock delivery is recorded separately; check these trades.`
          );
        }
      }

      if (!executions.length) {
        setMessage(
          `Schwab shows no stock or option trades from ${fromDate} to ${tradingDate}.`
        );
        return;
      }

      setFileName(`Schwab — ${fromDate} to ${tradingDate}`);
      showPreview(
        { executions, warnings, skippedRows: 0 },
        true
      );
    } catch (error) {
      console.error("Schwab import failed:", error);
      setMessage("Could not reach Schwab. Please try again.");
    } finally {
      setSchwabLoading(false);
    }
  }

  /** Adds only the stop (and its risk) to trades that are already saved. */
  async function addMissingStops() {
    const items = duplicateAnalysis.missingStops;
    if (!items.length || saving || syncing || !storageLoaded) return;

    setSaving(true);
    let done = 0;

    try {
      for (const { saved, stop } of items) {
        const result = await reviewTrade(String(saved.id), {
          strategy: saved.strategy || "",
          grade: saved.grade || "",
          notes: saved.notes || "",
          stop,
        });

        if (!result.success) {
          setMessage(
            `Stops added to ${done} of ${items.length} trade(s). ${saved.symbol} failed: ${result.error || "Unknown error"}`
          );
          return;
        }
        done++;
      }

      setMessage(
        `Stops added to ${done} trade(s). R is now based on each trade's own risk.`
      );
    } finally {
      setSaving(false);
    }
  }

  async function appendTrades() {
  if (!previewReady || saving || syncing || !storageLoaded) {
    return;
  }

  const newTrades = duplicateAnalysis.newTrades;

  if (newTrades.length === 0) {
    setMessage("No new trades to import.");
    return;
  }

  if (
    !confirm(
      `Import ${newTrades.length} new trade(s)?\n\n` +
        "Existing trades will not be modified.\n\n" +
        "Continue only after reviewing the preview."
    )
  ) {
    return;
  }

  setSaving(true);

  try {
    const result = await addTrades(newTrades);

    if (!result.success) {
      setMessage(
        `Import failed: ${result.error || "Unknown error"}`
      );
      return;
    }

    setMessage(
      `Supabase confirmed ${result.added} new trade(s). ` +
        `${result.skipped} duplicate(s) skipped.`
    );

    // Show practice trades right away: they are hidden under Real accounts.
    if (newTrades.every(isPaperTrade)) setView("paper");

    setPreviewTrades([]);
    setPreviewReady(false);
    setFileName("");
  } catch (error) {
    console.error("Import failed:", error);

    setMessage(
      "Import failed. Check Supabase before retrying."
    );
  } finally {
    setSaving(false);
  }
}

   

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white">
      <div className="mb-5">
        <h2 className="text-xl font-bold">
          Import Trades
        </h2>

        <p className="mt-1 text-sm text-slate-400">
          Import broker executions and review the
          calculated trades before saving.
        </p>

        <p className="mt-2 text-xs text-emerald-400">
          Protected mode: Replace All Trades is disabled.
        </p>
      </div>

      <div className="space-y-5">
        <div>
          <label
            htmlFor="broker-source"
            className="block text-sm text-slate-400"
          >
            Broker Source
          </label>

          <select
            id="broker-source"
            value={brokerType}
            onChange={(event) => {
              setBrokerType(
                event.target.value as BrokerType
              );
              resetPreview();
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
          >
            <option value="DAS">DAS Trader</option>
            <option value="IBKR">
              Interactive Brokers
            </option>
            <option value="Thinkorswim">
              Thinkorswim
            </option>
            <option value="Schwab">
              Schwab (automatic)
            </option>
            <option value="Alpaca">
              Alpaca Paper (practice)
            </option>
          </select>
        </div>

        <div>
          <label
            htmlFor="trading-date"
            className="block text-sm text-slate-400"
          >
            Trading Date
          </label>

          <input
            id="trading-date"
            type="date"
            suppressHydrationWarning
            value={tradingDate}
            onChange={(event) => {
              setTradingDate(event.target.value);
              resetPreview();
            }}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
          />

          <p className="mt-1 text-xs text-slate-500">
            Filled in automatically with today&apos;s
            date in New York time (Friday on weekends).
            Change it only if your file is from another
            day. If the file includes its own dates,
            those are used instead.
          </p>
        </div>

        {brokerType === "Schwab" ? (
          <div className="rounded-lg border border-slate-700 bg-slate-900 p-4">
            {!schwabStatus ? (
              <p className="text-sm text-slate-400">
                Checking Schwab connection...
              </p>
            ) : !schwabStatus.configured ||
              !schwabStatus.allowed ? (
              <p className="text-sm text-slate-400">
                Schwab is not set up for this account yet.
                See Settings &gt; Schwab Connection.
              </p>
            ) : !schwabStatus.connected || needsReconnect ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-amber-200">
                  {schwabStatus.expired || needsReconnect
                    ? "Your weekly Schwab sign-in has expired."
                    : "Schwab is not connected yet."}
                </p>
                <a
                  href="/api/schwab/connect"
                  className="rounded-lg bg-amber-400 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-300"
                >
                  {schwabStatus.expired || needsReconnect
                    ? "Reconnect Schwab"
                    : "Connect Schwab"}
                </a>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-slate-400">
                  <p>
                    Reads your stock and option trades, with
                    Schwab&apos;s exact fees, up to the trading
                    date above. Positions held overnight are
                    matched; only finished trades are imported.
                  </p>
                  <label className="mt-2 flex items-center gap-2">
                    <span>Look back</span>
                    <select
                      id="schwab-lookback"
                      value={schwabLookbackDays}
                      onChange={(event) =>
                        setSchwabLookbackDays(
                          Number(event.target.value)
                        )
                      }
                      className="rounded-md border border-slate-700 bg-slate-950 p-1.5 text-white"
                    >
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={90}>90 days</option>
                      <option value={365}>1 year</option>
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSchwabImport()}
                  disabled={schwabLoading}
                  className="rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {schwabLoading
                    ? "Reading Schwab..."
                    : "Import from Schwab"}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div>
            <label
              htmlFor="csv-file"
              className="block text-sm text-slate-400"
            >
              Select Broker CSV File
            </label>

            <input
              id="csv-file"
              type="file"
              accept=".csv,.txt"
              onChange={(event) => {
                const file = event.target.files?.[0];

                if (file) {
                  void handleFile(file);
                }

                event.target.value = "";
              }}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-3 text-white"
            />
          </div>
        )}

        {fileName && (
          <p className="text-sm text-slate-400">
            Source: {fileName}
          </p>
        )}

        {message && (
          <div
            role="status"
            className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-300"
          >
            {message}
          </div>
        )}

        {previewReady && (
          <div className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
            <h3 className="text-lg font-bold">
              Import Preview
            </h3>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <PreviewCard
                label="Executions"
                value={String(executionCount)}
              />

              <PreviewCard
                label="Built Trades"
                value={String(previewTrades.length)}
              />

              <PreviewCard
                label="New Trades"
                value={String(
                  duplicateAnalysis.newTrades.length
                )}
              />

              <PreviewCard
                label="Possible Duplicates"
                value={String(
                  duplicateAnalysis.duplicateCount
                )}
              />

              <PreviewCard
                label="Skipped Rows"
                value={String(skippedRows)}
              />

              <PreviewCard
                label="Preview P&L (after fees)"
                value={`$${money(totalPnL)}`}
              />

              <PreviewCard
                label="Commissions & Fees"
                value={`$${money(totalFees)}`}
              />
            </div>

            {duplicateAnalysis.crossSourceCount > 0 && (
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-200">
                {duplicateAnalysis.crossSourceCount} trade(s)
                were already imported from another source
                (for example a DAS file) and will be skipped,
                so nothing is counted twice.
              </div>
            )}

            {warnings.length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-300">
                <h4 className="mb-2 font-bold">
                  Import Warnings
                </h4>

                <ul className="list-disc space-y-1 pl-5">
                  {warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[1050px] text-left text-sm">
                <thead className="bg-slate-800 text-slate-400">
                  <tr>
                    <th className="p-3">Opened (NY)</th>
                    <th className="p-3">Closed (NY)</th>
                    <th className="p-3">Symbol</th>
                    <th className="p-3">Direction</th>
                    <th className="p-3">Quantity</th>
                    <th className="p-3">Entry</th>
                    <th className="p-3">Exit</th>
                    <th className="p-3">Stop</th>
                    <th className="p-3">Gross P&L</th>
                    <th className="p-3">Fees</th>
                    <th className="p-3">Net P&L</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-800">
                  {previewTrades.map((trade) => {
                    const isNew =
                      duplicateAnalysis.newTrades.some(
                        (item) =>
                          item.sourceKey === trade.sourceKey
                      );

                    return (
                      <tr key={trade.sourceKey}>
                        <td className="whitespace-nowrap p-3 text-slate-300">
                          {previewTime(trade.entryDate)}
                        </td>

                        <td className="whitespace-nowrap p-3 text-slate-300">
                          {trade.open ? "—" : previewTime(trade.exitDate)}
                        </td>

                        <td className="p-3 font-semibold">
                          {trade.symbol}
                        </td>

                        <td className="p-3">
                          {trade.direction}
                        </td>

                        <td className="p-3">
                          {trade.quantity}
                        </td>

                        <td className="p-3">
                          {trade.entry.toFixed(4)}
                        </td>

                        <td className="p-3">
                          {trade.open
                            ? "OPEN"
                            : trade.exit.toFixed(4)}
                        </td>

                        <td className="p-3 text-slate-400">
                          {trade.stop ? trade.stop.toFixed(4) : "—"}
                        </td>

                        <td
                          className={
                            trade.grossProfit >= 0
                              ? "p-3 text-emerald-400/80"
                              : "p-3 text-red-400/80"
                          }
                        >
                          {money(trade.grossProfit)}
                        </td>

                        <td className="p-3 text-slate-400">
                          {money(
                            (trade.commission || 0) +
                              (trade.fees || 0)
                          )}
                        </td>

                        <td
                          className={
                            trade.profit >= 0
                              ? "p-3 font-semibold text-emerald-400"
                              : "p-3 font-semibold text-red-400"
                          }
                        >
                          {money(trade.profit)}
                        </td>

                        <td className="p-3">
                          {isNew
                            ? "New"
                            : "Possible duplicate"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950 p-3 text-xs text-slate-400">
              Preview only. No trades have been saved.
              Review the execution count, positions,
              and P&L before importing.
            </div>

            {duplicateAnalysis.missingStops.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-500/30 bg-sky-500/10 p-4 text-sm text-sky-200">
                <p>
                  {duplicateAnalysis.missingStops.length} saved trade(s)
                  have no stop, and this file includes it. Prices,
                  quantities and P&amp;L will not change.
                </p>
                <button
                  type="button"
                  onClick={() => void addMissingStops()}
                  disabled={saving || syncing || !storageLoaded}
                  className="rounded-lg bg-sky-500 px-4 py-2 font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {saving ? "Adding stops..." : "Add stops to saved trades"}
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
  void appendTrades();
}}
               disabled={
  duplicateAnalysis.newTrades.length === 0 ||
  saving ||
  syncing ||
  !storageLoaded
}
                className="rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Append New Trades
              </button>

              <button
                type="button"
      
                onClick={resetPreview}
                className="rounded-lg border border-slate-600 bg-slate-800 px-5 py-3 font-semibold text-white hover:bg-slate-700"
              >
                Cancel Preview
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function PreviewCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-950 p-3">
      <div className="text-xs text-slate-400">
        {label}
      </div>

      <div className="mt-1 text-lg font-bold">
        {value}
      </div>
    </div>
  );
}