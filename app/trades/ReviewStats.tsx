"use client";

import { useEffect, useMemo, useState } from "react";
import { REVIEW_GRADES, useTrades, type Trade } from "../context/TradesContext";
import { GradeBadge, setupLabel } from "../components/TradeReview";
import { newYorkToday, shiftDay } from "../../lib/marketTime";
import { tradeRisk } from "../../lib/risk";
import { useDefaultRisk } from "../../lib/useDefaultRisk";
import { createClient } from "../../lib/supabase/client";

/**
 * Strategy Set Review and performance by grade and setup.
 * Category 1/2 = A+, A, B (trades that follow the strategy).
 * Category 3/4 = C, D (trades that don't).
 */

type Period = "all" | "month" | "30d" | "week" | "custom";

const PERIODS: { value: Period; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "month", label: "This month" },
  { value: "30d", label: "Last 30 days" },
  { value: "week", label: "This week" },
  { value: "custom", label: "Custom" },
];

const CATEGORY_12 = ["A+", "A", "B"];
const CATEGORY_34 = ["C", "D"];

type Stats = {
  trades: number;
  wins: number;
  losses: number;
  net: number;
  grossWin: number;
  grossLoss: number; // positive number
  rTotal: number; // sum of R over trades with a known risk
  rTrades: number;
  estimated: number; // trades whose R uses the default risk
};

const EMPTY: Stats = { trades: 0, wins: 0, losses: 0, net: 0, grossWin: 0, grossLoss: 0, rTotal: 0, rTrades: 0, estimated: 0 };

function add(stats: Stats, trade: Trade, defaultRisk: number): Stats {
  const profit = Number(trade.profit) || 0;
  const { risk, source } = tradeRisk(trade, defaultRisk);
  return {
    trades: stats.trades + 1,
    wins: stats.wins + (profit > 0 ? 1 : 0),
    losses: stats.losses + (profit < 0 ? 1 : 0),
    net: stats.net + profit,
    grossWin: stats.grossWin + (profit > 0 ? profit : 0),
    grossLoss: stats.grossLoss + (profit < 0 ? -profit : 0),
    rTotal: stats.rTotal + (risk > 0 ? profit / risk : 0),
    rTrades: stats.rTrades + (risk > 0 ? 1 : 0),
    estimated: stats.estimated + (source === "default" ? 1 : 0),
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

function avgWin(stats: Stats) {
  return stats.wins ? stats.grossWin / stats.wins : 0;
}

function avgLoss(stats: Stats) {
  return stats.losses ? stats.grossLoss / stats.losses : 0;
}

function r(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}R`;
}

function rangeFor(period: Period, customFrom: string, customTo: string): { from: string; to: string } {
  const today = newYorkToday();
  switch (period) {
    case "all":
      return { from: "", to: "" };
    case "month":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "30d":
      return { from: shiftDay(today, -29), to: today };
    case "week": {
      const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday
      return { from: shiftDay(today, -((weekday + 6) % 7)), to: today };
    }
    case "custom":
      return { from: customFrom, to: customTo };
  }
}

function StatsTable({
  title,
  rows,
  firstColumn,
  showR,
}: {
  title: string;
  firstColumn: string;
  showR: boolean;
  rows: { key: string; label: React.ReactNode; stats: Stats; muted?: boolean }[];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-800">
      <div className="bg-slate-950 px-4 py-2.5 text-sm font-semibold text-slate-200">{title}</div>
      <table className="w-full min-w-[760px] text-sm">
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
            {showR && <th className="px-3 py-2 text-right font-medium">Total R</th>}
            {showR && (
              <th className="px-3 py-2 text-right font-medium" title="Average R per trade (expectancy)">
                Avg R
              </th>
            )}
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
              <td className="px-3 py-2.5 text-right text-emerald-300/90">{stats.wins ? money(avgWin(stats)) : "—"}</td>
              <td className="px-3 py-2.5 text-right text-red-300/90">{stats.losses ? money(-avgLoss(stats)) : "—"}</td>
              <td className="px-3 py-2.5 text-right">{stats.trades ? profitFactor(stats) : "—"}</td>
              {showR && <td className="px-3 py-2.5 text-right">{stats.rTrades ? r(stats.rTotal) : "—"}</td>}
              {showR && (
                <td className="px-3 py-2.5 text-right">{stats.rTrades ? r(stats.rTotal / stats.rTrades) : "—"}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SetColumn({
  title,
  subtitle,
  stats,
  days,
  accent,
  showR,
}: {
  title: string;
  subtitle: string;
  stats: Stats;
  days: number;
  accent: string;
  showR: boolean;
}) {
  const ratioCount = stats.losses ? (stats.wins / stats.losses).toFixed(2) : stats.wins ? "∞" : "—";
  const ratioDollar = avgLoss(stats) ? (avgWin(stats) / avgLoss(stats)).toFixed(2) : avgWin(stats) ? "∞" : "—";
  const line = (label: string, value: React.ReactNode, hint?: string) => (
    <div className="flex items-baseline justify-between gap-3 py-1" title={hint}>
      <span className="text-slate-400">{label}</span>
      <span className="font-semibold text-slate-100">{value}</span>
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
      <div className={`font-semibold ${accent}`}>{title}</div>
      <div className="mb-2 text-xs text-slate-500">{subtitle}</div>
      {stats.trades === 0 ? (
        <p className="py-4 text-slate-500">No trades.</p>
      ) : (
        <>
          {line("Trades", stats.trades)}
          {line("Winning %", `${pct(stats.wins, stats.trades).toFixed(2)}%`)}
          {line("Average winner", stats.wins ? money(avgWin(stats)) : "—")}
          {line("Average loser", stats.losses ? money(-avgLoss(stats)) : "—")}
          {line("Winners : losers (count)", ratioCount, `${stats.wins} winners ÷ ${stats.losses} losers`)}
          {line("Avg winner ÷ avg loser ($)", ratioDollar, "Average winning trade ÷ average losing trade, in dollars")}
          {line(
            "Average trades per day",
            days ? (stats.trades / days).toFixed(2) : "—",
            `${stats.trades} trades ÷ ${days} trading days in this set`
          )}
          {line(
            "Net P&L",
            <span className={stats.net >= 0 ? "text-emerald-400" : "text-red-400"}>{money(stats.net)}</span>
          )}
          {showR && stats.rTrades > 0 && line("Total R · Avg R", `${r(stats.rTotal)} · ${r(stats.rTotal / stats.rTrades)}`)}
        </>
      )}
    </div>
  );
}

export default function ReviewStats() {
  const { trades } = useTrades();
  const defaultRisk = useDefaultRisk();
  const [period, setPeriod] = useState<Period>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [setupFilter, setSetupFilter] = useState("");

  const { from, to } = rangeFor(period, customFrom, customTo);

  const setupOptions = useMemo(() => {
    const names = new Map<string, string>();
    for (const trade of trades) {
      const name = setupLabel(trade.strategy);
      if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    }
    return [...names.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [trades]);

  const data = useMemo(() => {
    const inPeriod = trades.filter((trade) => {
      const day = String(trade.date).slice(0, 10);
      return (!from || day >= from) && (!to || day <= to);
    });
    const inSet = setupFilter
      ? inPeriod.filter((trade) => setupLabel(trade.strategy).toLowerCase() === setupFilter)
      : inPeriod;

    let all = EMPTY;
    let cat12 = EMPTY;
    let cat34 = EMPTY;
    const days = new Set<string>();
    const gradeMap = new Map<string, Stats>();
    for (const trade of inSet) {
      all = add(all, trade, defaultRisk);
      days.add(String(trade.date).slice(0, 10));
      if (CATEGORY_12.includes(trade.grade || "")) cat12 = add(cat12, trade, defaultRisk);
      if (CATEGORY_34.includes(trade.grade || "")) cat34 = add(cat34, trade, defaultRisk);
      const grade = REVIEW_GRADES.includes(trade.grade || "") ? (trade.grade as string) : "";
      gradeMap.set(grade, add(gradeMap.get(grade) || EMPTY, trade, defaultRisk));
    }

    // The setup table always covers every setup in the period.
    const setupMap = new Map<string, { name: string; stats: Stats }>();
    for (const trade of inPeriod) {
      const name = setupLabel(trade.strategy);
      const key = name.toLowerCase();
      const entry = setupMap.get(key) || { name: name || "No setup", stats: EMPTY };
      setupMap.set(key, { name: entry.name, stats: add(entry.stats, trade, defaultRisk) });
    }

    return {
      all,
      cat12,
      cat34,
      days: days.size,
      gradeMap,
      setups: [...setupMap.entries()]
        .sort(([keyA, a], [keyB, b]) => {
          if (!keyA) return 1;
          if (!keyB) return -1;
          return b.stats.net - a.stats.net;
        })
        .map(([key, value]) => ({ key, ...value })),
    };
  }, [trades, from, to, setupFilter, defaultRisk]);

  const { all, cat12, cat34, days } = data;
  const graded = cat12.trades + cat34.trades;
  const notGraded = all.trades - graded;
  const showR = all.rTrades > 0;

  // Automatic observations.
  const observations: string[] = [];
  if (all.trades > 0) {
    if (graded === 0) {
      observations.push("No trades in this set are graded yet. Grade them in the Journal to see the strategy split.");
    } else {
      observations.push(
        `Discipline: ${pct(cat12.trades, graded).toFixed(0)}% of graded trades were A+/A/B (${cat12.trades} of ${graded}).`
      );
      if (cat34.trades > cat12.trades) {
        observations.push(`You took more C/D trades (${cat34.trades}) than A+/A/B trades (${cat12.trades}).`);
      }
      if (cat34.trades > 0 && cat34.net < 0) {
        observations.push(
          `C/D trades cost ${money(cat34.net)}. Without them, net P&L would have been ${money(all.net - cat34.net)} instead of ${money(all.net)}.`
        );
      }
      if (cat12.trades > 0 && cat34.trades > 0) {
        observations.push(
          `Win rate: ${pct(cat12.wins, cat12.trades).toFixed(1)}% on A+/A/B vs ${pct(cat34.wins, cat34.trades).toFixed(1)}% on C/D.`
        );
      }
      if (notGraded > 0) {
        observations.push(`${notGraded} trade${notGraded === 1 ? " is" : "s are"} not graded, so they are in neither category.`);
      }
    }
  }

  const setKey = `${from || "all"}_${to || "all"}|${setupFilter || "all"}`;

  const gradeRows = [
    ...REVIEW_GRADES.map((grade) => ({
      key: grade,
      label: <GradeBadge grade={grade} />,
      stats: data.gradeMap.get(grade) || EMPTY,
      muted: !data.gradeMap.get(grade),
    })),
    {
      key: "none",
      label: <span className="text-slate-400">Not graded</span>,
      stats: data.gradeMap.get("") || EMPTY,
      muted: true,
    },
  ];

  const setupRows = data.setups.map((row) => ({
    key: row.key || "none",
    label: row.key ? row.name : <span className="text-slate-400">No setup</span>,
    stats: row.stats,
    muted: !row.key,
  }));

  const setupName = setupOptions.find(([key]) => key === setupFilter)?.[1];

  return (
    <section className="rounded-xl bg-slate-900 p-6 text-white">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Strategy Set Review</h2>
          <p className="mt-1 text-sm text-slate-400">
            Category 1/2 = A+, A, B (following the strategy) · Category 3/4 = C, D. Grade trades in the Journal or
            from a trade&apos;s chart.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Setup"
            value={setupFilter}
            onChange={(event) => setSetupFilter(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
          >
            <option value="">All setups</option>
            {setupOptions.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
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
      </div>

      {period === "custom" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-400">
          From
          <input
            type="date"
            aria-label="From date"
            value={customFrom}
            onChange={(event) => setCustomFrom(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
          />
          to
          <input
            type="date"
            aria-label="To date"
            value={customTo}
            onChange={(event) => setCustomTo(event.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
          />
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          { label: "Total trades", value: all.trades, color: "text-white" },
          { label: "Category 1/2 (A+/A/B)", value: cat12.trades, color: "text-emerald-300" },
          { label: "Category 3/4 (C/D)", value: cat34.trades, color: "text-amber-300" },
          { label: "Not graded", value: notGraded, color: "text-slate-400" },
          {
            label: "Discipline %",
            value: graded ? `${pct(cat12.trades, graded).toFixed(0)}%` : "—",
            color: "text-sky-300",
            hint: "Category 1/2 trades ÷ graded trades",
          },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-800 bg-slate-950 p-3" title={card.hint}>
            <div className="text-xs text-slate-400">{card.label}</div>
            <div className={`text-xl font-bold ${card.color}`}>{card.value}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <SetColumn title="Total performance" subtitle="All trades" stats={all} days={days} accent="text-white" showR={showR} />
        <SetColumn
          title="Strategy stats"
          subtitle="Category 1/2 · A+, A, B"
          stats={cat12}
          days={days}
          accent="text-emerald-300"
          showR={showR}
        />
        <SetColumn
          title="Non-strategy stats"
          subtitle="Category 3/4 · C, D"
          stats={cat34}
          days={days}
          accent="text-amber-300"
          showR={showR}
        />
      </div>

      {showR && all.estimated > 0 && (
        <p className="mt-2 text-xs text-slate-500">
          R uses each trade&apos;s stop where one is entered; {all.estimated} trade{all.estimated === 1 ? "" : "s"} use
          the default Risk Per Trade from Settings (${defaultRisk.toFixed(2)}).
        </p>
      )}

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
          <div className="mb-2 font-semibold text-slate-200">Observations (automatic)</div>
          {observations.length ? (
            <ul className="list-disc space-y-1 pl-5 text-slate-300">
              {observations.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : (
            <p className="text-slate-500">No trades in this set.</p>
          )}
        </div>
        <SetObservations
          key={setKey}
          setKey={setKey}
          label={`${from || "first trade"} → ${to || "today"}${setupName ? ` · ${setupName}` : ""}`}
        />
      </div>

      <div className="mt-6 space-y-4">
        <StatsTable title="By grade" firstColumn="Grade" rows={gradeRows} showR={showR} />
        {setupRows.length > 0 ? (
          <StatsTable title="By setup" firstColumn="Setup" rows={setupRows} showR={showR} />
        ) : (
          <p className="text-sm text-slate-500">No trades in this period.</p>
        )}
      </div>
    </section>
  );
}

const NEEDS_TABLE =
  "Saving observations needs a one-time database update (supabase/strategy_set_reviews.sql).";

function missingTable(message: string) {
  return /strategy_set_reviews|does not exist|schema cache/i.test(message);
}

/** Your own written observations for this set, saved in Supabase. */
function SetObservations({ setKey, label }: { setKey: string; label: string }) {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState("");
  const [status, setStatus] = useState<{ text: string; good: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const supabase = createClient();
        const { data, error } = await supabase
          .from("strategy_set_reviews")
          .select("observations")
          .eq("set_key", setKey)
          .maybeSingle();
        if (!active) return;
        if (error) {
          if (missingTable(error.message)) setStatus({ text: NEEDS_TABLE, good: false });
          return;
        }
        const value = String(data?.observations || "");
        setText(value);
        setSaved(value);
      } catch {
        // Leave empty.
      }
    })();
    return () => {
      active = false;
    };
  }, [setKey]);

  async function save() {
    setSaving(true);
    setStatus(null);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not signed in.");
      const { error } = await supabase.from("strategy_set_reviews").upsert(
        {
          user_id: user.id,
          set_key: setKey,
          observations: text.trim().slice(0, 4000),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,set_key" }
      );
      if (error) throw error;
      setSaved(text.trim());
      setStatus({ text: "Observations saved.", good: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save.";
      setStatus({ text: missingTable(message) ? NEEDS_TABLE : message, good: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
      <div className="font-semibold text-slate-200">Your observations</div>
      <div className="mb-2 text-xs text-slate-500">For this set: {label}</div>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={4}
        maxLength={4000}
        placeholder="e.g. I took more Category 3 trades this week; stop trading after 11:00"
        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100 placeholder:text-slate-600"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || text.trim() === saved}
          className="rounded-lg bg-emerald-500 px-4 py-1.5 font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save observations"}
        </button>
        {status && (
          <span role="status" className={status.good ? "text-emerald-300" : "text-amber-300"}>
            {status.text}
          </span>
        )}
      </div>
    </div>
  );
}
