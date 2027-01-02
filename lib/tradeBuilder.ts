import type { Trade } from "../app/context/TradesContext";
import { isPaperTrade, PAPER_ACCOUNT } from "./accountView";
import { riskFromStop } from "./risk";

/**
 * Reading executions and turning them into trades. Shared by the import
 * screen and the automatic Schwab import, so both follow the same rules.
 */

export type BrokerType = "DAS" | "IBKR" | "Thinkorswim" | "Schwab" | "Alpaca";
export type Side = "Buy" | "Sell";
export type Direction = "Long" | "Short";

export type Execution = {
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

export type BuiltTrade = Trade & {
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

export type ParseResult = {
  executions: Execution[];
  warnings: string[];
  skippedRows: number;
};

export type Position = {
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

export function numberValue(value: unknown): number {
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
export function previewTime(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(value || "");
  if (!match) return value || "";
  return `${match[2]}/${match[3]}/${match[1].slice(2)}${match[4] ? ` ${match[4]}:${match[5]}` : ""}`;
}

export function money(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function normalizeHeader(value: string): string {
  return value
    .replace(/\uFEFF/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function getValue(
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

export function normalizeSide(value: unknown): Side | null {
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
export function sideEffect(value: unknown): "OPENING" | "CLOSING" | "" {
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
export function decodeDasOption(symbol: string): string | null {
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

/** True for names like "AMD 01/15/27 530C", or a spread: "XSP 12/31/26 735/725P". */
export function isOptionName(symbol: string): boolean {
  return /\s\d{2}\/\d{2}\/\d{2}\s[\d.]+(?:\/[\d.]+)?[CP]$/.test(symbol);
}

/** Standard option symbols (Alpaca): "XSP261231P00735000" -> "XSP 12/31/26 735P". */
export function decodeOccOption(symbol: string): string | null {
  const match = symbol.match(/^([A-Z]{1,6})\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
  if (!match) return null;
  const [, root, yy, mm, dd, kind, strike] = match;
  return `${root} ${mm}/${dd}/${yy} ${Number(strike) / 1000}${kind}`;
}

export function detectSeparator(text: string): string {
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

export function parseDelimited(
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

export function validDate(value: string): boolean {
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
export function defaultTradingDate(now: Date = new Date()): string {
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

export function localDateTime(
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

export function parseOtherDate(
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

export function stableHash(value: string): string {
  let hash = 2166136261;

  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return (hash >>> 0).toString(36);
}

export function executionIdentity(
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

export function tradeIdentity(trade: Trade): string {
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
export function dasDateTime(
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
export function shiftDate(date: string, days: number): string {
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
export function crossSourceIdentity(trade: Trade): string {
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

export function parseExecutions(
  text: string,
  broker: BrokerType,
  tradingDate: string,
  /** Used when the file has no account column. */
  defaultAccount = broker === "Alpaca" ? PAPER_ACCOUNT : "DEFAULT"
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
    } else if (broker === "Alpaca") {
      symbol = decodeOccOption(symbol) || symbol;
      if (isOptionName(symbol)) multiplier = 100;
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
      ]) || defaultAccount;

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

export function createPosition(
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

/** How far apart the two halves of a reversal may be reported. */
const REVERSAL_SECONDS = 10;

/**
 * Reversing a position sends two orders at once: close the old one, open the
 * new one. Brokers can list the opening fill first. Read that way, the opening
 * fill would close the old position and the closing fill would have nothing to
 * close. This puts fills the broker labels as opening/closing in the order that
 * fits the position; unlabelled fills keep their place.
 */
function inTradingOrder(group: Execution[]): Execution[] {
  const waiting = [...group];
  const result: Execution[] = [];
  const seconds = (execution: Execution) =>
    Date.parse(`${execution.date.slice(0, 19)}Z`) / 1000;
  const change = (execution: Execution) =>
    execution.side === "Buy" ? execution.quantity : -execution.quantity;
  let held = 0;

  while (waiting.length > 0) {
    const next = waiting[0];
    // A closing fill must be on the other side and not larger than the position.
    const closes = (execution: Execution) =>
      held * change(execution) < 0 &&
      Math.abs(change(execution)) <= Math.abs(held) + 1e-9;
    const within = (limit: number, test: (execution: Execution) => boolean) =>
      waiting.findIndex(
        (execution, index) =>
          index > 0 && seconds(execution) - seconds(next) <= limit && test(execution)
      );

    let pick = 0;
    if (next.positionEffect === "OPENING" && held * change(next) < 0) {
      pick = within(
        REVERSAL_SECONDS,
        (execution) => execution.positionEffect === "CLOSING" && closes(execution)
      );
    } else if (next.positionEffect === "CLOSING" && !closes(next)) {
      // Opened and closed within the same second, listed the other way round.
      pick = within(
        0,
        (execution) =>
          execution.positionEffect === "OPENING" &&
          change(execution) * change(next) < 0 &&
          held * change(execution) >= 0
      );
    }

    const [chosen] = waiting.splice(Math.max(pick, 0), 1);
    // A closing fill without a position is skipped below, so it changes nothing.
    if (!(chosen.positionEffect === "CLOSING" && Math.abs(held) < 1e-9)) {
      held += change(chosen);
      if (Math.abs(held) < 1e-9) held = 0;
    }
    result.push(chosen);
  }

  return result;
}

export function buildTrades(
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

    for (const execution of inTradingOrder(group)) {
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
                : `${execution.symbol}: a closing ${execution.side.toLowerCase()} was skipped because its opening is not in this file (DAS files contain one day). Import this position with Schwab (no file needed), which matches positions across days.`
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
            : "Import them with Schwab (no file needed), which matches positions across days."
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
