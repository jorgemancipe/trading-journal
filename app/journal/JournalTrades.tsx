"use client";

import { useState } from "react";
import { useTrades } from "../context/TradesContext";
import TradeChart from "../components/TradeChart";
import TradeReview, { GradeBadge, setupLabel } from "../components/TradeReview";

/**
 * The selected day's trades on the Journal page. Click a trade to show its
 * chart (one at a time, to stay within the free chart-data limit).
 */
export default function JournalTrades({ date }: { date: string }) {
  const { trades } = useTrades();
  const [openId, setOpenId] = useState<string | null>(null);

  const dayTrades = trades
    .filter((trade) => String(trade.date).slice(0, 10) === date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const total = dayTrades.reduce((sum, trade) => sum + (Number(trade.profit) || 0), 0);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Trades on this day</h2>
          <p className="mt-1 text-sm text-slate-400">
            Click a trade to see its chart and to review it: setup, grade (A+ to D) and notes.
          </p>
        </div>
        {dayTrades.length > 0 && (
          <div className={`text-lg font-bold ${total >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {dayTrades.length} trade{dayTrades.length === 1 ? "" : "s"} ·{" "}
            {total < 0 ? "-" : ""}${Math.abs(total).toFixed(2)}
          </div>
        )}
      </div>

      {dayTrades.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">No trades recorded on this date.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {dayTrades.map((trade, index) => {
            const id = String(trade.id ?? index);
            const open = openId === id;
            const profit = Number(trade.profit) || 0;
            const time = String(trade.date).slice(11, 16);

            return (
              <li key={`${id}-${index}`} className="rounded-xl border border-slate-800 bg-slate-950">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-900"
                >
                  <span className="flex items-center gap-3">
                    <span className="text-slate-500">{open ? "▾" : "▸"}</span>
                    <span className="font-semibold">{trade.symbol}</span>
                    <span className="text-sm text-slate-400">
                      {trade.direction || trade.side} · {trade.quantity}
                      {time && time !== "00:00" ? ` · ${time}` : ""}
                    </span>
                    <GradeBadge grade={trade.grade} />
                    {setupLabel(trade.strategy) && (
                      <span className="rounded-md border border-slate-700 px-1.5 py-0.5 text-xs text-slate-300">
                        {setupLabel(trade.strategy)}
                      </span>
                    )}
                  </span>
                  <span className={`font-semibold ${profit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {profit < 0 ? "-" : ""}${Math.abs(profit).toFixed(2)}
                  </span>
                </button>

                {open && (
                  <div className="space-y-4 border-t border-slate-800 p-4">
                    <TradeReview key={String(trade.id)} trade={trade} />
                    <TradeChart trade={trade} height={360} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
