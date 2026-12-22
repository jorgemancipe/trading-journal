"use client";

import { useMemo, useState } from "react";
import { REVIEW_GRADES, useTrades, type Trade } from "../context/TradesContext";
import { GradeBadge, setupLabel } from "../components/TradeReview";
import { newYorkToday, shiftDay } from "../../lib/marketTime";

/**
 * Performance by grade (A+ … D) and by setup, for a chosen period.
 * Shows whether the best-graded trades and setups actually make the money.
 */

type Period = "all" | "month" | "30d" | "week";

const PERIODS: { value: Period; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "month", label: "This month" },
  { value: "30d", label: "Last 30 days" },
  { value: "week", label: "This week" },
];

type Stats = {
  trades: number;
  wins: number;
  losses: number;
  net: number;
  grossWin: number;
  grossLoss: number; // positive number
};

const EMPTY: Stats = { trades: 0, wins: 0, losses: 0, net: 0, grossWin: 0, grossLoss: 0 };

function add(stats: Stats, profit: number): Stats {
  return {
    trades: stats.trades + 1,
    wins: stats.wins + (profit > 0 ? 1 : 0),
    losses: stats.losses + (profit < 0 ? 1 : 0),
    net: stats.net + profit,
    grossWin: stats.grossWin + (profit > 0 ? profit : 0),
    grossLoss: stats.grossLoss + (profit < 0 ? -profit : 0),
  };
}

function money(value: number) {
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function pct(part: number, whole: number) {
  return whole > 0 ? (part / whole) * 100 : 0;
}

function profitFactor(stats: Stats) {
  if (stats.grossLoss === 0) return stats.grossWin > 0 ? "∞" : "—";
  return (stats.grossWin / stats.grossLoss).toFixed(2);
}

function periodStart(period: Period): string | null {
  const today = newYorkToday();
  if (period === "all") return null;
  if (period === "month") return `${today.slice(0, 7)}-01`;
  if (period === "30d") return shiftDay(today, -29);
  // This week: since Monday (New York date).
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftDay(today, -((weekday + 6) % 7));
}

function StatsTable({
  title,
  rows,
  firstColumn,
}: {
  title: string;
  firstColumn: string;
  rows: { key: string; label: React.ReactNode; stats: Stats; muted?: boolean }[];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-800">
      <div className="bg-slate-950 px-4 py-2.5 text-sm font-semibold text-slate-200">{title}</div>
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-slate-950 text-xs uppercase tracking-wide text-slate-400">
          <tr>
            <th className="px-4 py-2 text-left font-medium">{firstColumn}</th>
            <th className="px-3 py-2 text-right font-medium">Trades</th>
            <th className="px-3 py-2 text-right font-medium">Win rate</th>
            <th className="px-3 py-2 text-right font-medium">Net P&amp;L</th>
            <th className="px-3 py-2 text-right font-medium">Avg / trade</th>
            <th className="px-3 py-2 text-right font-medium">Avg win</th>
            <th className="px-3 py-2 text-right font-medium">Avg loss</th>
            <th className="px-3 py-2 text-right font-medium" title="Gross wins ÷ gross losses; above 1 makes money">
              Profit factor
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {rows.map(({ key, label, stats, muted }) => (
            <tr key={key} className={muted ? "text-slate-500" : "text-slate-200"}>
              <td className="px-4 py-2.5">{label}</td>
              <td className="px-3 py-2.5 text-right">{stats.trades}</td>
              <td className="px-3 py-2.5 text-right">
                {stats.trades ? `${pct(stats.wins, stats.trades).toFixed(1)}%` : "—"}
              </td>
              <td
                className={`px-3 py-2.5 text-right font-semibold ${
                  !stats.trades ? "" : stats.net >= 0 ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {stats.trades ? money(stats.net) : "—"}
              </td>
              <td className="px-3 py-2.5 text-right">{stats.trades ? money(stats.net / stats.trades) : "—"}</td>
              <td className="px-3 py-2.5 text-right text-emerald-300/90">
                {stats.wins ? money(stats.grossWin / stats.wins) : "—"}
              </td>
              <td className="px-3 py-2.5 text-right text-red-300/90">
                {stats.losses ? money(-stats.grossLoss / stats.losses) : "—"}
              </td>
              <td className="px-3 py-2.5 text-right">{stats.trades ? profitFactor(stats) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ReviewStats() {
  const { trades } = useTrades();
  const [period, setPeriod] = useState<Period>("all");

  const { byGrade, bySetup, graded, total, good, weak } = useMemo(() => {
    const start = periodStart(period);
    const inPeriod: Trade[] = start
      ? trades.filter((trade) => String(trade.date).slice(0, 10) >= start)
      : trades;

    const gradeMap = new Map<string, Stats>();
    const setupMap = new Map<string, { name: string; stats: Stats }>();
    let goodStats = EMPTY;
    let weakStats = EMPTY;
    let gradedCount = 0;

    for (const trade of inPeriod) {
      const profit = Number(trade.profit) || 0;
      const grade = REVIEW_GRADES.includes(trade.grade || "") ? (trade.grade as string) : "";
      gradeMap.set(grade, add(gradeMap.get(grade) || EMPTY, profit));
      if (grade) gradedCount += 1;
      if (grade === "A+" || grade === "A") goodStats = add(goodStats, profit);
      if (grade === "C" || grade === "D") weakStats = add(weakStats, profit);

      const name = setupLabel(trade.strategy);
      const key = name.toLowerCase();
      const entry = setupMap.get(key) || { name: name || "No setup", stats: EMPTY };
      setupMap.set(key, { name: entry.name, stats: add(entry.stats, profit) });
    }

    return {
      byGrade: gradeMap,
      bySetup: [...setupMap.entries()]
        .sort(([keyA, a], [keyB, b]) => {
          // Named setups by net P&L (best first); "No setup" last.
          if (!keyA) return 1;
          if (!keyB) return -1;
          return b.stats.net - a.stats.net;
        })
        .map(([key, value]) => ({ key, ...value })),
      graded: gradedCount,
      total: inPeriod.length,
      good: goodStats,
      weak: weakStats,
    };
  }, [trades, period]);

  const gradeRows = [
    ...REVIEW_GRADES.map((grade) => ({
      key: grade,
      label: <GradeBadge grade={grade} />,
      stats: byGrade.get(grade) || EMPTY,
      muted: !byGrade.get(grade),
    })),
    {
      key: "none",
      label: <span className="text-slate-400">Not graded</span>,
      stats: byGrade.get("") || EMPTY,
      muted: true,
    },
  ];

  const setupRows = bySetup.map((row) => ({
    key: row.key || "none",
    label: row.key ? row.name : <span className="text-slate-400">No setup</span>,
    stats: row.stats,
    muted: !row.key,
  }));

  return (
    <section className="rounded-xl bg-slate-900 p-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Performance by Grade &amp; Setup</h2>
          <p className="mt-1 text-sm text-slate-400">
            Graded: <span className="font-semibold text-slate-200">{graded}</span> of {total} trades
            {total > 0 ? ` (${pct(graded, total).toFixed(0)}%)` : ""}. Grade trades in the Journal or from a trade&apos;s chart.
          </p>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Period">
          {PERIODS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={period === item.value}
              onClick={() => setPeriod(item.value)}
              className={`rounded-lg px-3 py-1.5 text-sm ${
                period === item.value
                  ? "bg-emerald-500 font-semibold text-slate-950"
                  : "border border-slate-700 text-slate-300 hover:border-emerald-500/60"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {good.trades > 0 && weak.trades > 0 && (
        <p className="mt-4 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-300">
          <span className="font-semibold text-emerald-300">A+ / A</span>: {good.trades} trade{good.trades === 1 ? "" : "s"},{" "}
          {pct(good.wins, good.trades).toFixed(0)}% wins, {money(good.net)} ({money(good.net / good.trades)} per trade)
          {" · "}
          <span className="font-semibold text-amber-300">C / D</span>: {weak.trades} trade{weak.trades === 1 ? "" : "s"},{" "}
          {pct(weak.wins, weak.trades).toFixed(0)}% wins, {money(weak.net)} ({money(weak.net / weak.trades)} per trade)
        </p>
      )}

      <div className="mt-4 space-y-4">
        <StatsTable title="By grade" firstColumn="Grade" rows={gradeRows} />
        {setupRows.length > 0 ? (
          <StatsTable title="By setup" firstColumn="Setup" rows={setupRows} />
        ) : (
          <p className="text-sm text-slate-500">No trades in this period.</p>
        )}
      </div>
    </section>
  );
}
