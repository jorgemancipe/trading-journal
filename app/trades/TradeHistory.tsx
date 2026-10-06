"use client";

import { useMemo, useState } from "react";
import { useTrades } from "../context/TradesContext";

type SortField =
  | "date"
  | "symbol"
  | "side"
  | "quantity"
  | "entry"
  | "exit"
  | "profit"
  | "rMultiple";

type SortDirection = "asc" | "desc";

export default function TradeHistory() {
  const { trades, setTrades, clearTrades } = useTrades() as any;

  const [search, setSearch] = useState("");
  const [sideFilter, setSideFilter] = useState("ALL");
  const [strategyFilter, setStrategyFilter] = useState("ALL");
  const [resultFilter, setResultFilter] = useState("ALL");
  const [sortField, setSortField] = useState<SortField>("date");
  const [sortDirection, setSortDirection] =
    useState<SortDirection>("desc");

  function n(value: any) {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  }

  function formatMoney(value: any) {
    const amount = n(value);

    return amount.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function formatPrice(value: any) {
    return n(value).toFixed(4);
  }

  function normalizeDate(value: any) {
    if (!value) return "";

    if (typeof value === "string") {
      return value.substring(0, 10);
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "";
    }

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
  }

  function getDirection(trade: any) {
    if (trade.direction) {
      return String(trade.direction);
    }

    const side = String(trade.side || "").toUpperCase();

    if (side === "BUY" || side === "B") {
      return "Long";
    }

    if (side === "SELL" || side === "S") {
      return "Short";
    }

    return side || "Unknown";
  }

  function getRMultiple(trade: any) {
    const risk = Math.abs(n(trade.risk));

    if (risk <= 0) {
      return 0;
    }

    return n(trade.profit) / risk;
  }

  function save(updatedTrades: any[]) {
    localStorage.setItem("trades", JSON.stringify(updatedTrades));
    setTrades(updatedTrades);
  }

  function tradeKey(trade: any) {
    return [
      normalizeDate(trade.date),
      String(trade.symbol || "").toUpperCase(),
      String(trade.side || ""),
      n(trade.quantity),
      n(trade.entry).toFixed(4),
      n(trade.exit).toFixed(4),
      n(trade.profit).toFixed(2),
    ].join("|");
  }

  const duplicateMap = useMemo(() => {
    const map: Record<string, number> = {};

    trades.forEach((trade: any) => {
      const key = tradeKey(trade);
      map[key] = (map[key] || 0) + 1;
    });

    return map;
  }, [trades]);

  function isDuplicate(trade: any) {
    return duplicateMap[tradeKey(trade)] > 1;
  }

  function deleteTrade(tradeToDelete: any) {
    if (!confirm("Delete this trade?")) {
      return;
    }

    const updatedTrades = trades.filter(
      (trade: any) => trade !== tradeToDelete
    );

    save(updatedTrades);
  }

  function deleteDuplicates() {
    if (!confirm("Remove duplicate trades?")) {
      return;
    }

    const seen = new Set<string>();

    const updatedTrades = trades.filter((trade: any) => {
      const key = tradeKey(trade);

      if (seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    });

    const removedCount = trades.length - updatedTrades.length;

    save(updatedTrades);
    alert(`Removed ${removedCount} duplicate trade(s).`);
  }

  function clearEverything() {
    if (!confirm("Delete ALL trades? This cannot be undone.")) {
      return;
    }

    localStorage.removeItem("trades");
    clearTrades();
  }

  const strategies = useMemo(() => {
    const values = new Set<string>();

    trades.forEach((trade: any) => {
      const strategy = String(trade.strategy || "").trim();

      if (strategy) {
        values.add(strategy);
      }
    });

    return Array.from(values).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [trades]);

  const filteredTrades = useMemo(() => {
    const searchText = search.trim().toLowerCase();

    const filtered = trades.filter((trade: any) => {
      const symbol = String(trade.symbol || "").toLowerCase();
      const strategy = String(
        trade.strategy || ""
      ).toLowerCase();
      const broker = String(trade.broker || "").toLowerCase();
      const account = String(trade.account || "").toLowerCase();
      const direction = getDirection(trade).toUpperCase();
      const profit = n(trade.profit);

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

      const matchesResult =
        resultFilter === "ALL" ||
        (resultFilter === "WIN" && profit > 0) ||
        (resultFilter === "LOSS" && profit < 0) ||
        (resultFilter === "BREAKEVEN" && profit === 0);

      return (
        matchesSearch &&
        matchesSide &&
        matchesStrategy &&
        matchesResult
      );
    });

    return filtered.sort((a: any, b: any) => {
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

        case "rMultiple":
          firstValue = getRMultiple(a);
          secondValue = getRMultiple(b);
          break;

        default:
          firstValue = 0;
          secondValue = 0;
      }

      if (
        typeof firstValue === "string" &&
        typeof secondValue === "string"
      ) {
        const comparison = firstValue.localeCompare(secondValue);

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
    resultFilter,
    sortField,
    sortDirection,
  ]);

  const summary = useMemo(() => {
    let netPnl = 0;
    let wins = 0;
    let losses = 0;

    filteredTrades.forEach((trade: any) => {
      const profit = n(trade.profit);

      netPnl += profit;

      if (profit > 0) wins++;
      if (profit < 0) losses++;
    });

    const total = filteredTrades.length;
    const winRate = total ? (wins / total) * 100 : 0;

    return {
      total,
      wins,
      losses,
      netPnl,
      winRate,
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
    if (sortField !== field) {
      return "";
    }

    return sortDirection === "asc" ? " ▲" : " ▼";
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
      "Net PnL",
      "R Multiple",
      "Strategy",
      "Broker",
      "Account",
    ];

    const rows = filteredTrades.map((trade: any) => [
      normalizeDate(trade.date),
      trade.symbol || "",
      getDirection(trade),
      n(trade.quantity),
      n(trade.entry),
      n(trade.exit),
      n(trade.profit).toFixed(2),
      getRMultiple(trade).toFixed(2),
      trade.strategy || "",
      trade.broker || "",
      trade.account || "",
    ]);

    const csv = [headers, ...rows]
      .map((row) =>
        row
          .map((value) => {
            const text = String(value).replace(/"/g, '""');
            return `"${text}"`;
          })
          .join(",")
      )
      .join("\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "edgelog-trades.csv";
    link.click();

    URL.revokeObjectURL(url);
  }

  function exportPDF() {
    if (!filteredTrades.length) {
      alert("No trades available to export.");
      return;
    }

    const reportWindow = window.open("");

    if (!reportWindow) {
      return;
    }

    const rows = filteredTrades
      .map(
        (trade: any) => `
          <tr>
            <td>${normalizeDate(trade.date)}</td>
            <td>${String(trade.symbol || "")}</td>
            <td>${getDirection(trade)}</td>
            <td>${n(trade.quantity)}</td>
            <td>${formatPrice(trade.entry)}</td>
            <td>${formatPrice(trade.exit)}</td>
            <td>${formatMoney(trade.profit)}</td>
            <td>${getRMultiple(trade).toFixed(2)}R</td>
            <td>${String(trade.strategy || "")}</td>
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

            h1 {
              margin-bottom: 4px;
            }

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

            th,
            td {
              border: 1px solid #d1d5db;
              padding: 8px;
              text-align: left;
            }

            th {
              background: #e5e7eb;
            }
          </style>
        </head>

        <body>
          <h1>EdgeLog Trading Performance Report</h1>
          <div>Generated from the current filtered trade history.</div>

          <div class="summary">
            <strong>Trades: ${summary.total}</strong>
            <strong>Net P&L: ${formatMoney(summary.netPnl)}</strong>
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
                <th>Net P&L</th>
                <th>R</th>
                <th>Strategy</th>
              </tr>
            </thead>

            <tbody>
              ${rows}
            </tbody>
          </table>
        </body>
      </html>
    `);

    reportWindow.document.close();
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
              Search, filter, analyze, and manage imported trades.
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
              onClick={deleteDuplicates}
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300 hover:bg-amber-500/20"
            >
              Remove Duplicates
            </button>

            <button
              type="button"
              onClick={clearEverything}
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-400 hover:bg-red-500/20"
            >
              Clear All
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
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
            label="Net P&L"
            value={formatMoney(summary.netPnl)}
            color={
              summary.netPnl >= 0
                ? "text-emerald-400"
                : "text-red-400"
            }
          />
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search symbol, strategy, broker..."
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-emerald-500"
          />

          <select
            value={sideFilter}
            onChange={(event) =>
              setSideFilter(event.target.value)
            }
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">All directions</option>
            <option value="LONG">Long only</option>
            <option value="SHORT">Short only</option>
          </select>

          <select
            value={strategyFilter}
            onChange={(event) =>
              setStrategyFilter(event.target.value)
            }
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
            value={resultFilter}
            onChange={(event) =>
              setResultFilter(event.target.value)
            }
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">All results</option>
            <option value="WIN">Winners</option>
            <option value="LOSS">Losers</option>
            <option value="BREAKEVEN">Breakeven</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-[1150px] w-full text-left text-sm">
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
                Broker
              </th>

              <th className="px-4 py-3 text-right font-medium">
                Action
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-800">
            {filteredTrades.map((trade: any, index: number) => {
              const duplicate = isDuplicate(trade);
              const profit = n(trade.profit);
              const direction = getDirection(trade);
              const rMultiple = getRMultiple(trade);

              return (
                <tr
                  key={`${trade.id || "no-id"}-${tradeKey(trade)}-${index}`}
                  className={
                    duplicate
                      ? "bg-red-950/30 hover:bg-red-950/50"
                      : "hover:bg-slate-900/70"
                  }
                >
                  <td className="whitespace-nowrap px-4 py-3 text-slate-400">
                    {normalizeDate(trade.date)}
                  </td>

                  <td className="px-4 py-3">
                    <div className="font-bold text-white">
                      {trade.symbol || "UNKNOWN"}

                      {duplicate && (
                        <span
                          className="ml-2 text-amber-400"
                          title="Possible duplicate"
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
                      rMultiple > 0
                        ? "text-emerald-400"
                        : rMultiple < 0
                          ? "text-red-400"
                          : "text-slate-400",
                    ].join(" ")}
                  >
                    {n(trade.risk) > 0
                      ? `${rMultiple.toFixed(2)}R`
                      : "N/A"}
                  </td>

                  <td className="px-4 py-3 text-slate-300">
                    {trade.strategy || "Unspecified"}
                  </td>

                  <td className="px-4 py-3 text-slate-400">
                    {trade.broker || "Unknown"}
                  </td>

                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => deleteTrade(trade)}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/20"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}

            {filteredTrades.length === 0 && (
              <tr>
                <td
                  colSpan={11}
                  className="px-4 py-12 text-center text-slate-500"
                >
                  No trades match the selected filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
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