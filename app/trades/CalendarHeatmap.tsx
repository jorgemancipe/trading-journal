"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTrades, type Trade } from "../context/TradesContext";

/**
 * Trading calendar: one month at a time, laid out like a wall calendar
 * (Sunday to Saturday) with a weekly total at the end of each row.
 * Each day shows its net P&L and trade count; click a day to open it
 * in the Journal.
 */

type DayStats = { pnl: number; trades: number; wins: number };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Trade dates are saved as New York local time ("2026-12-17T09:30:00"). */
function tradeDay(trade: Trade): string | null {
  const raw = String(trade.date || "");
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw);
  if (match) return match[1];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
}

function monthKey(year: number, month: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

function dayKey(year: number, month: number, day: number) {
  return `${monthKey(year, month)}-${String(day).padStart(2, "0")}`;
}

function money(value: number) {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function shortMoney(value: number) {
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  if (abs >= 10_000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return `${sign}$${abs.toLocaleString("en-US", { maximumFractionDigits: abs >= 100 ? 0 : 2 })}`;
}

function pnlColor(value: number) {
  return value > 0 ? "text-emerald-300" : value < 0 ? "text-red-300" : "text-slate-300";
}

/** Background tint: stronger for bigger days, relative to the month's biggest day. */
function dayStyle(pnl: number, scale: number): React.CSSProperties {
  if (pnl === 0 || scale === 0) return { backgroundColor: "rgba(148,163,184,0.10)" };
  const strength = 0.14 + 0.4 * Math.min(1, Math.abs(pnl) / scale);
  return {
    backgroundColor: pnl > 0 ? `rgba(16,185,129,${strength})` : `rgba(239,68,68,${strength})`,
  };
}

export default function CalendarHeatmap() {
  const { trades } = useTrades();

  const byDay = useMemo(() => {
    const days = new Map<string, DayStats>();
    for (const trade of trades) {
      const key = tradeDay(trade);
      if (!key) continue;
      const profit = Number(trade.profit || 0);
      const stats = days.get(key) || { pnl: 0, trades: 0, wins: 0 };
      stats.pnl += profit;
      stats.trades += 1;
      if (profit > 0) stats.wins += 1;
      days.set(key, stats);
    }
    return days;
  }, [trades]);

  // Default to the most recent month with trades.
  const latestMonth = useMemo(() => {
    let latest = "";
    for (const key of byDay.keys()) if (key > latest) latest = key;
    return latest ? latest.slice(0, 7) : "";
  }, [byDay]);

  const [chosenMonth, setChosenMonth] = useState<string | null>(null);
  const shownMonth = chosenMonth || latestMonth || monthKey(new Date().getFullYear(), new Date().getMonth());
  const year = Number(shownMonth.slice(0, 4));
  const month = Number(shownMonth.slice(5, 7)) - 1;

  function moveMonth(step: number) {
    const date = new Date(year, month + step, 1);
    setChosenMonth(monthKey(date.getFullYear(), date.getMonth()));
  }

  const monthsWithTrades = useMemo(() => {
    const set = new Set<string>();
    for (const key of byDay.keys()) set.add(key.slice(0, 7));
    return [...set].sort().reverse();
  }, [byDay]);

  // Build the weeks (rows) of the month, Sunday first.
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));

  let monthPnl = 0;
  let monthTrades = 0;
  let greenDays = 0;
  let redDays = 0;
  let scale = 0;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const stats = byDay.get(dayKey(year, month, day));
    if (!stats) continue;
    monthPnl += stats.pnl;
    monthTrades += stats.trades;
    if (stats.pnl > 0) greenDays += 1;
    if (stats.pnl < 0) redDays += 1;
    scale = Math.max(scale, Math.abs(stats.pnl));
  }

  return (
    <section className="rounded-xl bg-slate-900 p-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Trading Calendar</h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => moveMonth(-1)}
            aria-label="Previous month"
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm hover:border-emerald-500/60"
          >
            ‹
          </button>
          <div className="min-w-[150px] text-center text-lg font-semibold">
            {MONTHS[month]} {year}
          </div>
          <button
            type="button"
            onClick={() => moveMonth(1)}
            aria-label="Next month"
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm hover:border-emerald-500/60"
          >
            ›
          </button>
          {monthsWithTrades.length > 0 && (
            <select
              aria-label="Jump to a month with trades"
              value={monthsWithTrades.includes(shownMonth) ? shownMonth : ""}
              onChange={(event) => event.target.value && setChosenMonth(event.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
            >
              <option value="">Months with trades…</option>
              {monthsWithTrades.map((key) => (
                <option key={key} value={key}>
                  {MONTHS[Number(key.slice(5, 7)) - 1]} {key.slice(0, 4)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-400">
        <span>
          Month:{" "}
          <span className={`font-semibold ${pnlColor(monthPnl)}`}>{money(monthPnl)}</span>
        </span>
        <span>
          Trades: <span className="font-semibold text-slate-200">{monthTrades}</span>
        </span>
        <span>
          Green days: <span className="font-semibold text-emerald-300">{greenDays}</span>
        </span>
        <span>
          Red days: <span className="font-semibold text-red-300">{redDays}</span>
        </span>
      </div>

      <div className="mt-4 overflow-x-auto">
        <div className="grid min-w-[680px] grid-cols-[minmax(0,0.55fr)_repeat(5,minmax(0,1fr))_minmax(0,0.55fr)_minmax(110px,1fr)] gap-1.5">
          {WEEKDAYS.map((name) => (
            <div key={name} className="pb-1 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
              {name}
            </div>
          ))}
          <div className="pb-1 text-center text-xs font-semibold uppercase tracking-wide text-slate-500">
            Week
          </div>

          {weeks.map((week, weekIndex) => {
            let weekPnl = 0;
            let weekTrades = 0;
            for (const day of week) {
              if (!day) continue;
              const stats = byDay.get(dayKey(year, month, day));
              if (stats) {
                weekPnl += stats.pnl;
                weekTrades += stats.trades;
              }
            }

            return [
              ...week.map((day, dayIndex) => {
                if (!day) {
                  return <div key={`e-${weekIndex}-${dayIndex}`} className="min-h-[84px] rounded-lg bg-slate-950/40" />;
                }
                const key = dayKey(year, month, day);
                const stats = byDay.get(key);
                const weekend = dayIndex === 0 || dayIndex === 6;

                if (!stats) {
                  return (
                    <div
                      key={key}
                      className={`min-h-[84px] rounded-lg border border-slate-800 p-2 text-xs ${
                        weekend ? "bg-slate-950/40 text-slate-600" : "bg-slate-950 text-slate-500"
                      }`}
                    >
                      {day}
                    </div>
                  );
                }

                return (
                  <Link
                    key={key}
                    href={`/journal?date=${key}`}
                    title={`${key}: ${money(stats.pnl)} · ${stats.trades} trade${stats.trades === 1 ? "" : "s"} · ${stats.wins} win${stats.wins === 1 ? "" : "s"} — open in Journal`}
                    style={dayStyle(stats.pnl, scale)}
                    className="flex min-h-[84px] flex-col rounded-lg border border-slate-700/60 p-2 text-xs transition hover:ring-2 hover:ring-emerald-400/60"
                  >
                    <span className="text-slate-300">{day}</span>
                    <span className={`mt-auto text-sm font-bold ${pnlColor(stats.pnl)}`}>
                      {shortMoney(stats.pnl)}
                    </span>
                    <span className="text-slate-400">
                      {stats.trades} trade{stats.trades === 1 ? "" : "s"}
                    </span>
                  </Link>
                );
              }),
              <div
                key={`w-${weekIndex}`}
                className="flex min-h-[84px] flex-col justify-center rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs"
              >
                <span className="text-slate-500">Week {weekIndex + 1}</span>
                <span className={`text-sm font-bold ${weekTrades ? pnlColor(weekPnl) : "text-slate-600"}`}>
                  {weekTrades ? shortMoney(weekPnl) : "—"}
                </span>
                {weekTrades > 0 && (
                  <span className="text-slate-400">
                    {weekTrades} trade{weekTrades === 1 ? "" : "s"}
                  </span>
                )}
              </div>,
            ];
          })}
        </div>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        Green = profit, red = loss; a stronger color means a bigger day for that month. Click a day
        to open it in the Journal.
      </p>
    </section>
  );
}
