"use client";

import { useMemo, useState } from "react";
import { useTrades, type Trade } from "../context/TradesContext";
import TradeChartModal from "../components/TradeChartModal";
import { GradeBadge } from "../components/TradeReview";
import { REVIEW_GRADES } from "../context/TradesContext";
import { rMultiple, tradeRisk } from "../../lib/risk";
import { useDefaultRisk } from "../../lib/useDefaultRisk";

type SortField =
  | "date"
  | "symbol"
  | "side"
  | "quantity"
  | "entry"
  | "exit"
  | "profit"
  | "fees"
  | "rMultiple";

type SortDirection = "asc" | "desc";

type DatePreset =
  | "ALL"
  | "TODAY"
  | "THIS_WEEK"
  | "THIS_MONTH"
  | "LAST_MONTH"
  | "CUSTOM";

/** Commissions plus fees for one trade (already subtracted from Net P&L). */
function tradeFees(trade: Trade): number {
  return n(trade.commission) + n(trade.fees);
}

function n(value: unknown): number {
  if (value === null || value === undefined || value === "") {
    return 0;
  }

  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function formatMoney(value: unknown): string {
  return n(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPrice(value: unknown): string {
  return n(value).toFixed(4);
}

function normalizeDate(value: unknown): string {
  if (!value) return "";

  if (typeof value === "string") {
    return value.substring(0, 10);
  }

  const date = new Date(String(value));

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getDirection(trade: Trade): string {
  if (trade.direction) {
    return String(trade.direction);
  }

  const side = String(trade.side || "").toUpperCase();

  if (side === "BUY" || side === "B" || side === "LONG") {
    return "Long";
  }

  if (side === "SELL" || side === "S" || side === "SHORT") {
    return "Short";
  }

  return side || "Unknown";
}

/** R-multiple using the trade's own risk, else the default Risk Per Trade (0 = unknown). */
function getRMultiple(trade: Trade, defaultRisk: number): number {
  return rMultiple(trade, defaultRisk) ?? 0;
}

function tradeKey(trade: Trade): string {
  return [
    normalizeDate(trade.date),
    String(trade.symbol || "").trim().toUpperCase(),
    getDirection(trade).toUpperCase(),
    n(trade.quantity),
    n(trade.entry).toFixed(4),
    n(trade.exit).toFixed(4),
    n(trade.profit).toFixed(2),
  ].join("|");
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function csvCell(value: unknown): string {
  const text = String(value ?? "");

  // Prevent spreadsheet applications from interpreting
  // imported text as executable formulas.
  const safeText = /^[\s]*[=+\-@\t\r]/.test(text)
    ? `'${text}`
    : text;

  return `"${safeText.replace(/"/g, '""')}"`;
}

export default function TradeHistory() {
  const { trades, updateTrade, deleteTrade, canManageTrades, syncing } = useTrades();
  const defaultRisk = useDefaultRisk();

  const [editing, setEditing] = useState<Trade | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editSymbol, setEditSymbol] = useState("");
  const [editDirection, setEditDirection] = useState<"Long" | "Short">("Long");
  const [editQuantity, setEditQuantity] = useState(1);
  const [editEntry, setEditEntry] = useState(0);
  const [editExit, setEditExit] = useState(0);
  const [editRisk, setEditRisk] = useState(0);
  const [editFees, setEditFees] = useState(0);
  const [editCommission, setEditCommission] = useState(0);
  const [editStrategy, setEditStrategy] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [working, setWorking] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [actionError, setActionError] = useState(false);

  function startEditing(trade: Trade) {
    if (!canManageTrades || syncing || working) return;
    setEditing(trade);
    setEditDate(normalizeDate(trade.date));
    setEditSymbol(trade.symbol);
    setEditDirection(getDirection(trade).toUpperCase() === "SHORT" ? "Short" : "Long");
    setEditQuantity(n(trade.quantity));
    setEditEntry(n(trade.entry));
    setEditExit(n(trade.exit));
    setEditRisk(n(trade.risk));
    setEditFees(n(trade.fees));
    setEditCommission(n(trade.commission));
    setEditStrategy(trade.strategy || "");
    setEditNotes(trade.notes || "");
    setActionMessage("");
    setActionError(false);
  }

  async function saveEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !canManageTrades || syncing || working) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate) ||
        !Number.isFinite(new Date(editDate + "T12:00:00").getTime()) ||
        !editSymbol.trim() || !Number.isInteger(editQuantity) || editQuantity <= 0 ||
        ![editEntry, editExit, editRisk, editFees, editCommission].every(Number.isFinite) ||
        editEntry <= 0 || editExit <= 0 || editRisk < 0 || editFees < 0 || editCommission < 0) {
      setActionError(true);
      setActionMessage("Enter a valid date, symbol, positive quantity and prices, and nonnegative risk and expenses.");
      return;
    }
    const gross = (editDirection === "Long" ? editExit - editEntry : editEntry - editExit) * editQuantity;
    const net = gross - editFees - editCommission;
    const updated: Trade = {
      ...editing,
      date: `${editDate}T00:00:00`,
      symbol: editSymbol.trim().toUpperCase(),
      side: editDirection === "Long" ? "Buy" : "Sell",
      direction: editDirection,
      quantity: editQuantity,
      entry: editEntry,
      exit: editExit,
      risk: editRisk,
      fees: editFees,
      commission: editCommission,
      grossProfit: Number(gross.toFixed(2)),
      profit: Number(net.toFixed(2)),
      strategy: editStrategy.trim(),
      notes: editNotes,
    };
    setWorking(true);
    try {
      const result = await updateTrade(updated);
      if (!result.success) throw new Error(result.error || "Update was not confirmed.");
      setEditing(null);
      setActionError(false);
      setActionMessage(`Updated ${updated.symbol}. Supabase confirmed the change.`);
    } catch (error) {
      setActionError(true);
      setActionMessage(error instanceof Error ? error.message : "Update failed. Verify Supabase before retrying.");
    } finally {
      setWorking(false);
    }
  }

  async function removeTrade(trade: Trade) {
    if (!canManageTrades || syncing || working) return;
    if (!window.confirm(`Delete only ${trade.symbol} (${normalizeDate(trade.date)})? This cannot be undone.`)) return;
    setWorking(true);
    setActionMessage("");
    try {
      const result = await deleteTrade(String(trade.id));
      if (!result.success) throw new Error(result.error || "Deletion was not confirmed.");
      setActionError(false);
      setActionMessage(`Deleted ${trade.symbol}. Supabase confirmed the deletion.`);
    } catch (error) {
      setActionError(true);
      setActionMessage(error instanceof Error ? error.message : "Deletion failed. Verify Supabase before retrying.");
    } finally {
      setWorking(false);
    }
  }

  const [search, setSearch] = useState("");
  const [sideFilter, setSideFilter] = useState("ALL");
  const [strategyFilter, setStrategyFilter] = useState("ALL");
  const [gradeFilter, setGradeFilter] = useState("ALL");
  const [resultFilter, setResultFilter] = useState("ALL");

  const [datePreset, setDatePreset] =
    useState<DatePreset>("ALL");

  const [fromDate, setFromDate] = useState("");
  const [chartTrade, setChartTrade] = useState<Trade | null>(null);
  const [toDate, setToDate] = useState("");

  const [sortField, setSortField] =
    useState<SortField>("date");

  const [sortDirection, setSortDirection] =
    useState<SortDirection>("desc");

  const duplicateMap = useMemo(() => {
    const map: Record<string, number> = {};

    trades.forEach((trade) => {
      const key = tradeKey(trade);
      map[key] = (map[key] || 0) + 1;
    });

    return map;
  }, [trades]);

  function isDuplicate(trade: Trade): boolean {
    return duplicateMap[tradeKey(trade)] > 1;
  }

  const possibleDuplicateCount = useMemo(() => {
    return trades.filter(
      (trade) => duplicateMap[tradeKey(trade)] > 1
    ).length;
  }, [trades, duplicateMap]);

  function reviewDuplicates() {
    if (possibleDuplicateCount === 0) {
      alert("No possible duplicate trades were detected.");
      return;
    }

    alert(
      `${possibleDuplicateCount} trade records have matching trade details.\n\n` +
        "These records are highlighted in the table.\n\n" +
        "No trades have been deleted. Review them carefully before deciding whether they are duplicates."
    );
  }

  const strategies = useMemo(() => {
    const values = new Set<string>();

    trades.forEach((trade) => {
      const strategy = String(trade.strategy || "").trim();

      if (strategy) {
        values.add(strategy);
      }
    });

    return Array.from(values).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [trades]);

  const presetRange = useMemo(() => {
    const today = new Date();
    const todayKey = localDateKey(today);

    if (datePreset === "TODAY") {
      return {
        start: todayKey,
        end: todayKey,
      };
    }

    if (datePreset === "THIS_WEEK") {
      const start = new Date(today);

      const day = start.getDay();
      const daysSinceMonday = day === 0 ? 6 : day - 1;

      start.setDate(start.getDate() - daysSinceMonday);

      return {
        start: localDateKey(start),
        end: todayKey,
      };
    }

    if (datePreset === "THIS_MONTH") {
      const start = new Date(
        today.getFullYear(),
        today.getMonth(),
        1
      );

      return {
        start: localDateKey(start),
        end: todayKey,
      };
    }

    if (datePreset === "LAST_MONTH") {
      const start = new Date(
        today.getFullYear(),
        today.getMonth() - 1,
        1
      );

      const end = new Date(
        today.getFullYear(),
        today.getMonth(),
        0
      );

      return {
        start: localDateKey(start),
        end: localDateKey(end),
      };
    }

    if (datePreset === "CUSTOM") {
      return {
        start: fromDate,
        end: toDate,
      };
    }

    return {
      start: "",
      end: "",
    };
  }, [datePreset, fromDate, toDate]);

  const filteredTrades = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    const filtered = trades.filter((trade) => {
      const symbol = String(trade.symbol || "").toLowerCase();
      const strategy = String(trade.strategy || "").toLowerCase();
      const broker = String(trade.broker || "").toLowerCase();
      const account = String(trade.account || "").toLowerCase();

      const direction = getDirection(trade).toUpperCase();
      const profit = n(trade.profit);
      const tradeDate = normalizeDate(trade.date);

      const matchesSearch =
        !searchText ||
        symbol.includes(searchText) ||
        strategy.includes(searchText) ||
        broker.includes(searchText) ||
        account.includes(searchText);

      const matchesSide =
        sideFilter === "ALL" ||
        direction === sideFilter;

      const matchesStrategy =
        strategyFilter === "ALL" ||
        String(trade.strategy || "") === strategyFilter;

      const matchesGrade =
        gradeFilter === "ALL" ||
        (gradeFilter === "NONE" ? !trade.grade : trade.grade === gradeFilter);

      const matchesResult =
        resultFilter === "ALL" ||
        (resultFilter === "WIN" && profit > 0) ||
        (resultFilter === "LOSS" && profit < 0) ||
        (resultFilter === "BREAKEVEN" && profit === 0);

      const matchesStart =
        !presetRange.start ||
        tradeDate >= presetRange.start;

      const matchesEnd =
        !presetRange.end ||
        tradeDate <= presetRange.end;

      return (
        matchesSearch &&
        matchesSide &&
        matchesStrategy &&
        matchesGrade &&
        matchesResult &&
        matchesStart &&
        matchesEnd
      );
    });

    return filtered.sort((a, b) => {
      let firstValue: string | number;
      let secondValue: string | number;

      switch (sortField) {
        case "date":
          firstValue = new Date(a.date).getTime() || 0;
          secondValue = new Date(b.date).getTime() || 0;
          break;

        case "symbol":
          firstValue = String(a.symbol || "").toUpperCase();
          secondValue = String(b.symbol || "").toUpperCase();
          break;

        case "side":
          firstValue = getDirection(a);
          secondValue = getDirection(b);
          break;

        case "quantity":
          firstValue = n(a.quantity);
          secondValue = n(b.quantity);
          break;

        case "entry":
          firstValue = n(a.entry);
          secondValue = n(b.entry);
          break;

        case "exit":
          firstValue = n(a.exit);
          secondValue = n(b.exit);
          break;

        case "profit":
          firstValue = n(a.profit);
          secondValue = n(b.profit);
          break;

        case "fees":
          firstValue = tradeFees(a);
          secondValue = tradeFees(b);
          break;

        case "rMultiple":
          firstValue = getRMultiple(a, defaultRisk);
          secondValue = getRMultiple(b, defaultRisk);
          break;

        default:
          firstValue = 0;
          secondValue = 0;
      }

      if (
        typeof firstValue === "string" &&
        typeof secondValue === "string"
      ) {
        const comparison =
          firstValue.localeCompare(secondValue);

        return sortDirection === "asc"
          ? comparison
          : -comparison;
      }

      const comparison =
        Number(firstValue) - Number(secondValue);

      return sortDirection === "asc"
        ? comparison
        : -comparison;
    });
  }, [
    trades,
    search,
    sideFilter,
    strategyFilter,
    gradeFilter,
    resultFilter,
    presetRange,
    sortField,
    sortDirection,
    defaultRisk,
  ]);

  const summary = useMemo(() => {
    let netPnl = 0;
    let fees = 0;
    let wins = 0;
    let losses = 0;

    filteredTrades.forEach((trade) => {
      const profit = n(trade.profit);

      netPnl += profit;
      fees += tradeFees(trade);

      if (profit > 0) wins++;
      if (profit < 0) losses++;
    });

    const total = filteredTrades.length;

    return {
      total,
      wins,
      losses,
      netPnl,
      fees,
      winRate: total ? (wins / total) * 100 : 0,
    };
  }, [filteredTrades]);

  function changeSort(field: SortField) {
    if (sortField === field) {
      setSortDirection((current) =>
        current === "asc" ? "desc" : "asc"
      );
      return;
    }

    setSortField(field);
    setSortDirection("desc");
  }

  function sortIndicator(field: SortField) {
    if (sortField !== field) return "";

    return sortDirection === "asc" ? " ▲" : " ▼";
  }

  function selectDatePreset(preset: DatePreset) {
    setDatePreset(preset);

    if (preset !== "CUSTOM") {
      setFromDate("");
      setToDate("");
    }
  }

  function resetFilters() {
    setSearch("");
    setSideFilter("ALL");
    setStrategyFilter("ALL");
    setGradeFilter("ALL");
    setResultFilter("ALL");
    setDatePreset("ALL");
    setFromDate("");
    setToDate("");
    setSortField("date");
    setSortDirection("desc");
  }

  function exportCSV() {
    if (!filteredTrades.length) {
      alert("No trades available to export.");
      return;
    }

    const headers = [
      "Date",
      "Symbol",
      "Direction",
      "Quantity",
      "Entry",
      "Exit",
      "Gross PnL",
      "Commissions and Fees",
      "Net PnL",
      "R Multiple",
      "Strategy",
      "Grade",
      "Notes",
      "Broker",
      "Account",
    ];

    const rows = filteredTrades.map((trade) => [
      normalizeDate(trade.date),
      trade.symbol || "",
      getDirection(trade),
      n(trade.quantity),
      n(trade.entry),
      n(trade.exit),
      (n(trade.profit) + tradeFees(trade)).toFixed(2),
      tradeFees(trade).toFixed(2),
      n(trade.profit).toFixed(2),
      getRMultiple(trade, defaultRisk).toFixed(2),
      trade.strategy || "",
      trade.grade || "",
      trade.notes || "",
      trade.broker || "",
      trade.account || "",
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map(csvCell).join(","))
      .join("\r\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = "edgelog-trades.csv";

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportPDF() {
    if (!filteredTrades.length) {
      alert("No trades available to export.");
      return;
    }

    const reportWindow = window.open("", "_blank");

    if (!reportWindow) {
      alert("Please allow pop-ups to export the report.");
      return;
    }

    const rows = filteredTrades
      .map(
        (trade) => `
          <tr>
            <td>${escapeHtml(normalizeDate(trade.date))}</td>
            <td>${escapeHtml(trade.symbol)}</td>
            <td>${escapeHtml(getDirection(trade))}</td>
            <td>${n(trade.quantity)}</td>
            <td>${formatPrice(trade.entry)}</td>
            <td>${formatPrice(trade.exit)}</td>
            <td>${formatMoney(tradeFees(trade))}</td>
            <td>${formatMoney(trade.profit)}</td>
            <td>${getRMultiple(trade, defaultRisk).toFixed(2)}R</td>
            <td>${escapeHtml(trade.strategy || "")}</td>
          </tr>
        `
      )
      .join("");

    reportWindow.document.write(`
      <html>
        <head>
          <title>EdgeLog Trading Report</title>
          <style>
            body {
              padding: 24px;
              font-family: Arial, sans-serif;
              color: #111827;
            }
            h1 { margin-bottom: 4px; }
            .summary {
              display: flex;
              gap: 24px;
              margin: 20px 0;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              font-size: 12px;
            }
            th, td {
              border: 1px solid #d1d5db;
              padding: 8px;
              text-align: left;
            }
            th { background: #e5e7eb; }
          </style>
        </head>
        <body>
          <h1>EdgeLog Trading Performance Report</h1>
          <div>
            Generated from the current filtered trade history.
          </div>
          <div class="summary">
            <strong>Trades: ${summary.total}</strong>
            <strong>Net P&amp;L: ${formatMoney(summary.netPnl)}</strong>
            <strong>Commissions &amp; Fees: ${formatMoney(summary.fees)}</strong>
            <strong>Win Rate: ${summary.winRate.toFixed(1)}%</strong>
          </div>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Symbol</th>
                <th>Direction</th>
                <th>Quantity</th>
                <th>Entry</th>
                <th>Exit</th>
                <th>Fees</th>
                <th>Net P&amp;L</th>
                <th>R</th>
                <th>Strategy</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </body>
      </html>
    `);

    reportWindow.document.close();
    reportWindow.focus();
    reportWindow.print();
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
      <div className="border-b border-slate-800 p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="text-xl font-bold">
              Trade History
            </h2>

            <p className="mt-1 text-sm text-slate-400">
              Search, filter, analyze, and review your trades.
            </p>

            <p className="mt-2 text-xs text-emerald-400">
              {canManageTrades ? "TEST ENVIRONMENT: individual Edit and Delete enabled." : "Protected mode: Edit and Delete disabled outside EdgeLog-Test."}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={exportCSV}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-400 hover:bg-emerald-500/20"
            >
              Export CSV
            </button>

            <button
              type="button"
              onClick={exportPDF}
              className="rounded-lg border border-purple-500/40 bg-purple-500/10 px-3 py-2 text-sm font-semibold text-purple-300 hover:bg-purple-500/20"
            >
              Export PDF
            </button>

            <button
              type="button"
              onClick={reviewDuplicates}
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              Review Duplicates
            </button>

            <button
              type="button"
              disabled
              title="Temporarily disabled to protect trading records"
              className="cursor-not-allowed rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-500"
            >
              Clear All Disabled
            </button>
          </div>
        </div>

        {possibleDuplicateCount > 0 && (
          <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300">
            {possibleDuplicateCount} records have matching trade details.
            They are highlighted for review. No records have been removed.
          </div>
        )}

        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-6">
          <SummaryCard
            label="Filtered Trades"
            value={String(summary.total)}
          />

          <SummaryCard
            label="Wins"
            value={String(summary.wins)}
            color="text-emerald-400"
          />

          <SummaryCard
            label="Losses"
            value={String(summary.losses)}
            color="text-red-400"
          />

          <SummaryCard
            label="Win Rate"
            value={`${summary.winRate.toFixed(1)}%`}
            color="text-sky-400"
          />

          <SummaryCard
            label="Commissions & Fees"
            value={formatMoney(summary.fees)}
            color="text-slate-300"
          />

          <SummaryCard
            label="Net P&L"
            value={formatMoney(summary.netPnl)}
            color={
              summary.netPnl >= 0
                ? "text-emerald-400"
                : "text-red-400"
            }
          />
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <input
            type="search"
            aria-label="Search trades"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search symbol, strategy, broker..."
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-emerald-500"
          />

          <select
            aria-label="Filter trade direction"
            value={sideFilter}
            onChange={(event) => setSideFilter(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">All directions</option>
            <option value="LONG">Long only</option>
            <option value="SHORT">Short only</option>
          </select>

          <select
            aria-label="Filter trading strategy"
            value={strategyFilter}
            onChange={(event) => setStrategyFilter(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">All strategies</option>

            {strategies.map((strategy) => (
              <option key={strategy} value={strategy}>
                {strategy}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by grade"
            value={gradeFilter}
            onChange={(event) => setGradeFilter(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">All grades</option>
            {REVIEW_GRADES.map((value) => (
              <option key={value} value={value}>
                Grade {value}
              </option>
            ))}
            <option value="NONE">Not graded</option>
          </select>

          <select
            aria-label="Filter trade result"
            value={resultFilter}
            onChange={(event) => setResultFilter(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">All results</option>
            <option value="WIN">Winners</option>
            <option value="LOSS">Losers</option>
            <option value="BREAKEVEN">Breakeven</option>
          </select>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ["ALL", "All Dates"],
              ["TODAY", "Today"],
              ["THIS_WEEK", "This Week"],
              ["THIS_MONTH", "This Month"],
              ["LAST_MONTH", "Last Month"],
              ["CUSTOM", "Custom"],
            ] as [DatePreset, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => selectDatePreset(value)}
              className={[
                "rounded-lg border px-3 py-2 text-sm font-medium",
                datePreset === value
                  ? "border-emerald-500 bg-emerald-500/15 text-emerald-400"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:text-white",
              ].join(" ")}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={resetFilters}
            className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700"
          >
            Reset Filters
          </button>
        </div>

        {datePreset === "CUSTOM" && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-slate-400">
              From Date

              <input
                type="date"
                value={fromDate}
                onChange={(event) => setFromDate(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white outline-none focus:border-emerald-500"
              />
            </label>

            <label className="text-sm text-slate-400">
              To Date

              <input
                type="date"
                value={toDate}
                onChange={(event) => setToDate(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white outline-none focus:border-emerald-500"
              />
            </label>
          </div>
        )}
      </div>

      {actionMessage && (
        <div role="status" aria-live="polite" className={`m-4 rounded-lg border p-3 text-sm ${actionError ? "border-red-500 text-red-300" : "border-emerald-500 text-emerald-300"}`}>
          {actionMessage}
        </div>
      )}
      {editing && canManageTrades && (
        <form onSubmit={(event) => { void saveEdit(event); }} className="m-4 space-y-4 rounded-xl border border-sky-600/40 bg-slate-900 p-4" aria-label="Edit selected trade">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-bold">Edit trade: {editing.symbol}</h3>
            <button type="button" disabled={working} onClick={() => setEditing(null)} className="rounded border border-slate-600 px-3 py-2">Cancel</button>
          </div>
          <p className="text-xs text-amber-300">Test environment only. Editing recalculates gross and net P&amp;L; it preserves the record ID and source key. Review before saving.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm">Date<input aria-label="Edit date" type="date" required value={editDate} onChange={e => setEditDate(e.target.value)} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2" /></label>
            <label className="text-sm">Symbol<input aria-label="Edit symbol" required value={editSymbol} onChange={e => setEditSymbol(e.target.value)} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2" /></label>
            <label className="text-sm">Direction<select value={editDirection} onChange={e => setEditDirection(e.target.value as "Long" | "Short")} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2"><option value="Long">Long</option><option value="Short">Short</option></select></label>
            <label className="text-sm">Quantity<input aria-label="Edit quantity" type="number" min="1" step="1" required value={editQuantity} onChange={e => setEditQuantity(Number(e.target.value))} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2" /></label>
            {([
              ["Entry", editEntry, setEditEntry], ["Exit", editExit, setEditExit],
              ["Risk", editRisk, setEditRisk], ["Fees", editFees, setEditFees],
              ["Commission", editCommission, setEditCommission],
            ] as [string, number, (value: number) => void][]).map(([label, value, setter]) => (
              <label key={label} className="text-sm">{label}<input aria-label={`Edit ${label.toLowerCase()}`} type="number" min={label === "Entry" || label === "Exit" ? "0.0001" : "0"} step="any" required value={value} onChange={e => setter(Number(e.target.value))} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2" /></label>
            ))}
            <label className="text-sm">Strategy<input value={editStrategy} onChange={e => setEditStrategy(e.target.value)} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2" /></label>
            <label className="text-sm sm:col-span-2">Notes<textarea value={editNotes} onChange={e => setEditNotes(e.target.value)} className="mt-1 w-full rounded border border-slate-600 bg-slate-950 p-2" /></label>
          </div>
          <p className="text-sm">Calculated net P&amp;L: {formatMoney((editDirection === "Long" ? editExit - editEntry : editEntry - editExit) * editQuantity - editFees - editCommission)}</p>
          <button type="submit" disabled={working || syncing} className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold disabled:opacity-40">{working ? "Saving..." : "Save Changes"}</button>
        </form>
      )}
      <div className="overflow-x-auto">
        <table className="min-w-[1320px] w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase tracking-wider text-slate-400">
            <tr>
              <SortableHeader
                label="Date"
                onClick={() => changeSort("date")}
                indicator={sortIndicator("date")}
              />

              <SortableHeader
                label="Symbol"
                onClick={() => changeSort("symbol")}
                indicator={sortIndicator("symbol")}
              />

              <SortableHeader
                label="Direction"
                onClick={() => changeSort("side")}
                indicator={sortIndicator("side")}
              />

              <SortableHeader
                label="Quantity"
                onClick={() => changeSort("quantity")}
                indicator={sortIndicator("quantity")}
              />

              <SortableHeader
                label="Entry"
                onClick={() => changeSort("entry")}
                indicator={sortIndicator("entry")}
              />

              <SortableHeader
                label="Exit"
                onClick={() => changeSort("exit")}
                indicator={sortIndicator("exit")}
              />

              <SortableHeader
                label="Fees"
                onClick={() => changeSort("fees")}
                indicator={sortIndicator("fees")}
              />

              <SortableHeader
                label="Net P&L"
                onClick={() => changeSort("profit")}
                indicator={sortIndicator("profit")}
              />

              <SortableHeader
                label="R"
                onClick={() => changeSort("rMultiple")}
                indicator={sortIndicator("rMultiple")}
              />

              <th className="px-4 py-3 font-medium">
                Strategy
              </th>

              <th className="px-4 py-3 font-medium">
                Grade
              </th>

              <th className="px-4 py-3 font-medium">
                Broker
              </th>

              <th className="px-4 py-3 text-right font-medium">
                Action
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-800">
            {filteredTrades.map((trade, index) => {
              const duplicate = isDuplicate(trade);
              const profit = n(trade.profit);
              const direction = getDirection(trade);
              const rValue = getRMultiple(trade, defaultRisk);
              const riskInfo = tradeRisk(trade, defaultRisk);

              return (
                <tr
                  key={`${trade.id}-${trade.sourceKey || index}`}
                  className={
                    duplicate
                      ? "bg-amber-950/30 hover:bg-amber-950/50"
                      : "hover:bg-slate-900/70"
                  }
                >
                  <td className="whitespace-nowrap px-4 py-3 text-slate-400">
                    {normalizeDate(trade.date)}
                  </td>

                  <td className="px-4 py-3">
                    <div className="font-bold text-white">
                      <button
                        type="button"
                        onClick={() => setChartTrade(trade)}
                        title="Open chart"
                        className="hover:text-emerald-300 hover:underline"
                      >
                        {trade.symbol || "UNKNOWN"}
                      </button>

                      {duplicate && (
                        <span
                          className="ml-2 text-amber-400"
                          title="Possible duplicate. Review before taking action."
                          aria-label="Possible duplicate trade"
                        >
                          ⚠
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-4 py-3">
                    <span
                      className={[
                        "rounded-full px-2.5 py-1 text-xs font-semibold",
                        direction.toUpperCase() === "LONG"
                          ? "bg-emerald-500/10 text-emerald-400"
                          : direction.toUpperCase() === "SHORT"
                            ? "bg-red-500/10 text-red-400"
                            : "bg-slate-800 text-slate-300",
                      ].join(" ")}
                    >
                      {direction}
                    </span>
                  </td>

                  <td className="px-4 py-3 text-slate-300">
                    {n(trade.quantity)}
                  </td>

                  <td className="px-4 py-3 text-slate-300">
                    {formatPrice(trade.entry)}
                  </td>

                  <td className="px-4 py-3 text-slate-300">
                    {formatPrice(trade.exit)}
                  </td>

                  <td
                    className="px-4 py-3 text-slate-400"
                    title={`Commission ${formatMoney(n(trade.commission))} + fees ${formatMoney(n(trade.fees))}`}
                  >
                    {formatMoney(tradeFees(trade))}
                  </td>

                  <td
                    className={[
                      "px-4 py-3 font-bold",
                      profit > 0
                        ? "text-emerald-400"
                        : profit < 0
                          ? "text-red-400"
                          : "text-slate-300",
                    ].join(" ")}
                  >
                    {profit > 0 ? "+" : ""}
                    {formatMoney(profit)}
                  </td>

                  <td
                    className={[
                      "px-4 py-3 font-semibold",
                      rValue > 0
                        ? "text-emerald-400"
                        : rValue < 0
                          ? "text-red-400"
                          : "text-slate-400",
                    ].join(" ")}
                    title={
                      riskInfo.source === "trade"
                        ? `Risk $${riskInfo.risk.toFixed(2)} (this trade's stop)`
                        : riskInfo.source === "default"
                          ? `Risk $${riskInfo.risk.toFixed(2)} (default Risk Per Trade from Settings)`
                          : "No risk set"
                    }
                  >
                    {riskInfo.source === "none"
                      ? "N/A"
                      : `${riskInfo.source === "default" ? "≈" : ""}${rValue.toFixed(2)}R`}
                  </td>

                  <td className="px-4 py-3 text-slate-300">
                    {trade.strategy || "Unspecified"}
                  </td>

                  <td className="px-4 py-3">
                    {trade.grade ? <GradeBadge grade={trade.grade} /> : <span className="text-slate-600">—</span>}
                  </td>

                  <td className="px-4 py-3 text-slate-400">
                    {trade.broker || "Unknown"}
                  </td>

                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button type="button"
                        onClick={() => setChartTrade(trade)}
                        className="rounded-lg border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/10">
                        Chart
                      </button>
                      <button type="button" disabled={!canManageTrades || syncing || working}
                        onClick={() => startEditing(trade)}
                        className="rounded-lg border border-sky-500/40 px-3 py-1.5 text-xs font-semibold text-sky-300 disabled:cursor-not-allowed disabled:opacity-40">
                        Edit
                      </button>
                      <button type="button" disabled={!canManageTrades || syncing || working}
                        onClick={() => { void removeTrade(trade); }}
                        className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-300 disabled:cursor-not-allowed disabled:opacity-40">
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            {filteredTrades.length === 0 && (
              <tr>
                <td
                  colSpan={13}
                  className="px-4 py-12 text-center text-slate-500"
                >
                  No trades match the selected filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {chartTrade && (
        <TradeChartModal
          trade={chartTrade}
          onClose={() => setChartTrade(null)}
        />
      )}
    </section>
  );
}

function SummaryCard({
  label,
  value,
  color = "text-white",
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-3">
      <div className="text-xs text-slate-500">
        {label}
      </div>

      <div className={`mt-1 text-lg font-bold ${color}`}>
        {value}
      </div>
    </div>
  );
}

function SortableHeader({
  label,
  onClick,
  indicator,
}: {
  label: string;
  onClick: () => void;
  indicator: string;
}) {
  return (
    <th className="px-4 py-3 font-medium">
      <button
        type="button"
        onClick={onClick}
        className="whitespace-nowrap hover:text-white"
      >
        {label}
        {indicator}
      </button>
    </th>
  );
}