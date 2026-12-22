"use client";

import { Fragment, useMemo, useState } from "react";
import { REVIEW_GRADES, useTrades, type Trade } from "../context/TradesContext";
import TradeChart from "../components/TradeChart";
import TradeReview, { GradeBadge, setupLabel } from "../components/TradeReview";

/**
 * The selected day's trades on the Journal page, as a sortable table with
 * setup, grade and notes. Click a row to review the trade and see its chart
 * (one chart at a time, to stay within the free chart-data limit).
 */

type SortKey = "time" | "symbol" | "side" | "qty" | "setup" | "grade" | "notes" | "pnl";

const COLUMNS: { key: SortKey; label: string; align?: "right" }[] = [
  { key: "time", label: "Time" },
  { key: "symbol", label: "Symbol" },
  { key: "side", label: "Side" },
  { key: "qty", label: "Qty", align: "right" },
  { key: "setup", label: "Setup" },
  { key: "grade", label: "Grade" },
  { key: "notes", label: "Notes" },
  { key: "pnl", label: "P&L", align: "right" },
];

function side(trade: Trade) {
  return String(trade.direction || (String(trade.side).toLowerCase() === "buy" ? "Long" : "Short"));
}

// Grades sort best first (A+ … D); ungraded trades always go last.
function gradeRank(trade: Trade) {
  const index = REVIEW_GRADES.indexOf(trade.grade || "");
  return index === -1 ? null : index;
}

function sortValue(trade: Trade, key: SortKey): string | number | null {
  switch (key) {
    case "time":
      return String(trade.date);
    case "symbol":
      return String(trade.symbol);
    case "side":
      return side(trade);
    case "qty":
      return Number(trade.quantity) || 0;
    case "setup":
      return setupLabel(trade.strategy).toLowerCase() || null;
    case "grade":
      return gradeRank(trade);
    case "notes":
      return String(trade.notes || "").trim().toLowerCase() || null;
    case "pnl":
      return Number(trade.profit) || 0;
  }
}

export default function JournalTrades({ date }: { date: string }) {
  const { trades } = useTrades();
  const [openId, setOpenId] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("time");
  const [ascending, setAscending] = useState(true);

  const dayTrades = useMemo(
    () => trades.filter((trade) => String(trade.date).slice(0, 10) === date),
    [trades, date]
  );

  const sorted = useMemo(() => {
    const list = [...dayTrades];
    list.sort((a, b) => {
      const first = sortValue(a, sortKey);
      const second = sortValue(b, sortKey);
      // Empty values (no setup, no grade, no notes) stay at the bottom.
      if (first === null && second === null) return String(a.date).localeCompare(String(b.date));
      if (first === null) return 1;
      if (second === null) return -1;
      const compare =
        typeof first === "number" && typeof second === "number"
          ? first - second
          : String(first).localeCompare(String(second));
      return (ascending ? compare : -compare) || String(a.date).localeCompare(String(b.date));
    });
    return list;
  }, [dayTrades, sortKey, ascending]);

  function changeSort(key: SortKey) {
    if (key === sortKey) {
      setAscending((value) => !value);
    } else {
      setSortKey(key);
      // Biggest P&L and largest size first; everything else A to Z.
      setAscending(!(key === "pnl" || key === "qty"));
    }
  }

  const total = dayTrades.reduce((sum, trade) => sum + (Number(trade.profit) || 0), 0);
  const graded = dayTrades.filter((trade) => trade.grade).length;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Trades on this day</h2>
          <p className="mt-1 text-sm text-slate-400">
            Click a column title to sort. Click a trade to review it (setup, grade, notes) and see its chart.
          </p>
        </div>
        {dayTrades.length > 0 && (
          <div className="text-right">
            <div className={`text-lg font-bold ${total >= 0 ? "text-emerald-400" : "text-red-400"}`}>
              {dayTrades.length} trade{dayTrades.length === 1 ? "" : "s"} ·{" "}
              {total < 0 ? "-" : ""}${Math.abs(total).toFixed(2)}
            </div>
            <div className="text-sm text-slate-400">
              Graded: <span className="font-semibold text-slate-200">{graded}</span> of {dayTrades.length}
            </div>
          </div>
        )}
      </div>

      {dayTrades.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No trades recorded on this date.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-slate-950 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="w-8 px-2 py-2" aria-hidden="true" />
                {COLUMNS.map((column) => {
                  const active = sortKey === column.key;
                  return (
                    <th
                      key={column.key}
                      className={`px-3 py-2 font-medium ${column.align === "right" ? "text-right" : ""}`}
                      aria-sort={active ? (ascending ? "ascending" : "descending") : "none"}
                    >
                      <button
                        type="button"
                        onClick={() => changeSort(column.key)}
                        className={`uppercase hover:text-emerald-300 ${active ? "text-emerald-300" : ""}`}
                      >
                        {column.label}
                        {active ? (ascending ? " ▲" : " ▼") : ""}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800">
              {sorted.map((trade, index) => {
                const id = String(trade.id ?? index);
                const open = openId === id;
                const profit = Number(trade.profit) || 0;
                const time = String(trade.date).slice(11, 16);
                const setup = setupLabel(trade.strategy);
                const notes = String(trade.notes || "").trim();
                const toggle = () => setOpenId(open ? null : id);

                return (
                  <Fragment key={`${id}-${index}`}>
                    <tr
                      onClick={toggle}
                      className={`cursor-pointer ${open ? "bg-slate-800/60" : "bg-slate-900 hover:bg-slate-800/40"}`}
                    >
                      <td className="px-2 py-2.5 text-center text-slate-500">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            toggle();
                          }}
                          aria-expanded={open}
                          aria-label={`${open ? "Close" : "Open"} ${trade.symbol} ${time}`}
                        >
                          {open ? "▾" : "▸"}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-slate-300">
                        {time && time !== "00:00" ? time : "—"}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-white">{trade.symbol}</td>
                      <td className="px-3 py-2.5">
                        <span className={side(trade) === "Long" ? "text-emerald-300" : "text-red-300"}>
                          {side(trade)}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{trade.quantity}</td>
                      <td className="px-3 py-2.5 text-slate-200">
                        {setup || <span className="text-slate-600">—</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {trade.grade ? <GradeBadge grade={trade.grade} /> : <span className="text-slate-600">—</span>}
                      </td>
                      <td className="max-w-[260px] px-3 py-2.5 text-slate-400" title={notes || undefined}>
                        {notes ? <span className="block truncate">{notes}</span> : <span className="text-slate-600">—</span>}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold ${
                          profit >= 0 ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {profit < 0 ? "-" : ""}${Math.abs(profit).toFixed(2)}
                      </td>
                    </tr>

                    {open && (
                      <tr className="bg-slate-950">
                        <td colSpan={COLUMNS.length + 1} className="space-y-4 p-4">
                          <TradeReview key={id} trade={trade} />
                          <TradeChart trade={trade} height={360} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
