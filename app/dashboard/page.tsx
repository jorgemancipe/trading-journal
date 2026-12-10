"use client";

import { useMemo } from "react";
import { useTrades } from "../context/TradesContext";

type Grade = "A" | "B" | "F";
type Regime = "TRENDING" | "CHOPPY" | "DANGER" | "INSUFFICIENT R DATA";

type DashboardTrade = {
  profit: number;
  risk?: number;
  strategy?: string;
};

function avgR(trades: DashboardTrade[]) {
  if (!trades.length) return 0;
  return (
    trades.reduce(
      (sum, trade) => sum + trade.profit / Number(trade.risk),
      0
    ) / trades.length
  );
}

function equityCurve(trades: DashboardTrade[]) {
  let equity = 0;
  return trades.map((trade) => (equity += trade.profit));
}

function maxDDFromEquity(curve: number[]) {
  let peak = 0;
  let maxDD = 0;

  for (const value of curve) {
    if (value > peak) peak = value;
    const drawdown = peak - value;
    if (drawdown > maxDD) maxDD = drawdown;
  }

  return maxDD;
}

function normalize(values: number[]) {
  if (!values.length) return [];

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  return values.map((value, index) => ({
    x: index,
    y: 100 - ((value - min) / span) * 100,
  }));
}

function pointsAttr(points: { x: number; y: number }[]) {
  return points.map((point) => `${point.x},${point.y}`).join(" ");
}

function money(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  }).format(value);
}

export default function DashboardPage() {
  const { trades } = useTrades();

  const allTrades = useMemo(
    () =>
      trades.map((trade) => ({
        ...trade,
        profit: Number(trade.profit) || 0,
        risk: Number(trade.risk) || 0,
      })),
    [trades]
  );

  const riskQualifiedTrades = useMemo(
    () => allTrades.filter((trade) => Number(trade.risk) > 0),
    [allTrades]
  );

  const missingRiskCount = allTrades.length - riskQualifiedTrades.length;
  const hasRiskData = riskQualifiedTrades.length > 0;

  const averageR = avgR(riskQualifiedTrades);
  const recentR = avgR(riskQualifiedTrades.slice(-20));
  const riskQualifiedDrawdown = maxDDFromEquity(
    equityCurve(riskQualifiedTrades)
  );

  let regime: Regime = "INSUFFICIENT R DATA";
  let allowedStrategies: string[] = [];

  if (hasRiskData) {
    if (averageR <= 0 || riskQualifiedDrawdown >= 500) {
      regime = "DANGER";
      allowedStrategies = [];
    } else if (
      Math.abs(recentR - averageR) > 0.2 ||
      riskQualifiedDrawdown >= 250
    ) {
      regime = "CHOPPY";
      allowedStrategies = ["VWAP Reversion"];
    } else {
      regime = "TRENDING";
      allowedStrategies = ["ORB", "Momentum"];
    }
  }

  function gradeTrade(trade: DashboardTrade): Grade {
    const strategy = trade.strategy || "";

    if (regime === "DANGER" || regime === "INSUFFICIENT R DATA") {
      return "F";
    }

    if (!allowedStrategies.includes(strategy)) return "F";
    if (regime === "CHOPPY") return "B";
    return "A";
  }

  const gradedTrades = useMemo(
    () =>
      riskQualifiedTrades.map((trade) => ({
        ...trade,
        grade: gradeTrade(trade),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [riskQualifiedTrades, regime, allowedStrategies.join("|")]
  );

  const aTrades = gradedTrades.filter((trade) => trade.grade === "A");
  const abTrades = gradedTrades.filter(
    (trade) => trade.grade === "A" || trade.grade === "B"
  );

  const curveA = equityCurve(aTrades);
  const curveAB = equityCurve(abTrades);
  const curveAll = equityCurve(allTrades);

  const pointsA = normalize(curveA);
  const pointsAB = normalize(curveAB);
  const pointsAll = normalize(curveAll);

  const chartWidth = Math.max(
    pointsA.length,
    pointsAB.length,
    pointsAll.length,
    2
  );

  const finalA = curveA[curveA.length - 1] ?? 0;
  const finalAB = curveAB[curveAB.length - 1] ?? 0;
  const finalAll = curveAll[curveAll.length - 1] ?? 0;

  const ddA = maxDDFromEquity(curveA);
  const ddAB = maxDDFromEquity(curveAB);
  const ddAll = maxDDFromEquity(curveAll);

  const positivePnl = finalAll >= 0;

  return (
    <main className="min-h-screen bg-[#070b12] p-5 text-slate-100 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
              EdgeLog Performance
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
              Trading Dashboard
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">
              Account performance uses every cloud trade. R-based grading is
              calculated only when a trade contains a valid positive risk value.
            </p>
          </div>

          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Cloud data connected
          </div>
        </header>

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Total Trades"
            value={String(allTrades.length)}
            detail="All account trades"
            tone="neutral"
          />
          <MetricCard
            label="Net P&L"
            value={money(finalAll)}
            detail="All account trades"
            tone={positivePnl ? "positive" : "negative"}
          />
          <MetricCard
            label="Max Drawdown"
            value={money(ddAll)}
            detail="From all-trade equity curve"
            tone="negative"
          />
          <MetricCard
            label="R-Qualified"
            value={String(riskQualifiedTrades.length)}
            detail={`${missingRiskCount} missing risk data`}
            tone={riskQualifiedTrades.length > 0 ? "positive" : "warning"}
          />
        </section>

        <section className="grid grid-cols-1 gap-6 xl:grid-cols-[1.7fr_0.8fr]">
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  Account Equity Curve
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Normalized performance shape across all {allTrades.length} trades.
                </p>
              </div>

              <div className="text-left sm:text-right">
                <div className="text-xs uppercase tracking-wider text-slate-500">
                  Ending P&L
                </div>
                <div
                  className={`mt-1 text-xl font-bold ${
                    positivePnl ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {money(finalAll)}
                </div>
              </div>
            </div>

            <div className="mt-6 overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-4">
              {pointsAll.length > 0 ? (
                <svg
                  viewBox={`0 0 ${chartWidth - 1} 100`}
                  className="h-72 w-full"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="Normalized all-trade equity curve"
                >
                  <line
                    x1="0"
                    y1="25"
                    x2={chartWidth - 1}
                    y2="25"
                    stroke="#1e293b"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1="0"
                    y1="50"
                    x2={chartWidth - 1}
                    y2="50"
                    stroke="#1e293b"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1="0"
                    y1="75"
                    x2={chartWidth - 1}
                    y2="75"
                    stroke="#1e293b"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <polyline
                    points={pointsAttr(pointsAll)}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              ) : (
                <div className="grid h-72 place-items-center text-sm text-slate-500">
                  No trade data available yet.
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <MiniStat label="Trades" value={String(allTrades.length)} />
              <MiniStat label="Net P&L" value={money(finalAll)} />
              <MiniStat label="Max Drawdown" value={money(ddAll)} />
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Trading Regime
                  </div>
                  <div className="mt-2 text-lg font-bold text-white">{regime}</div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    hasRiskData
                      ? "bg-emerald-500/10 text-emerald-300"
                      : "bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {hasRiskData ? "Active" : "Waiting for R data"}
                </span>
              </div>

              <div className="mt-5 border-t border-slate-800 pt-4">
                <div className="text-xs uppercase tracking-wider text-slate-500">
                  Allowed strategies
                </div>
                <div className="mt-2 text-sm font-medium text-slate-200">
                  {allowedStrategies.length
                    ? allowedStrategies.join(", ")
                    : "None until R data is available"}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5">
              <div className="text-sm font-semibold text-amber-300">
                R-data coverage
              </div>
              <div className="mt-3 flex items-end justify-between gap-4">
                <div>
                  <div className="text-3xl font-bold text-white">
                    {riskQualifiedTrades.length}
                  </div>
                  <div className="mt-1 text-xs text-slate-400">
                    of {allTrades.length} trades qualified
                  </div>
                </div>
                <div className="text-right text-sm text-amber-200">
                  {missingRiskCount} missing
                </div>
              </div>

              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-amber-400"
                  style={{
                    width: `${
                      allTrades.length
                        ? (riskQualifiedTrades.length / allTrades.length) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>

              <p className="mt-4 text-xs leading-5 text-slate-400">
                A/B grading remains separate from account totals. EdgeLog does not
                invent risk values for imported trades.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">
                R-Based Performance
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                These grades use only trades with a valid positive risk value.
              </p>
            </div>
            <div className="text-xs text-slate-500">
              {riskQualifiedTrades.length} of {allTrades.length} eligible
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <PerformanceCard
              title="A-Only"
              subtitle="Ideal setups"
              value={finalA}
              drawdown={ddA}
              count={aTrades.length}
              accent="emerald"
            />
            <PerformanceCard
              title="A + B"
              subtitle="Acceptable setups"
              value={finalAB}
              drawdown={ddAB}
              count={abTrades.length}
              accent="amber"
            />
            <PerformanceCard
              title="All Account Trades"
              subtitle="Complete cloud dataset"
              value={finalAll}
              drawdown={ddAll}
              count={allTrades.length}
              accent="blue"
            />
          </div>
        </section>
      </div>
    </main>
  );
}

function MetricCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone: "neutral" | "positive" | "negative" | "warning";
}) {
  const toneClass = {
    neutral: "text-white",
    positive: "text-emerald-400",
    negative: "text-red-400",
    warning: "text-amber-300",
  }[tone];

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className={`mt-3 text-2xl font-bold ${toneClass}`}>{value}</div>
      <div className="mt-2 text-xs text-slate-400">{detail}</div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-3">
      <div className="text-xs uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 font-semibold text-slate-200">{value}</div>
    </div>
  );
}

function PerformanceCard({
  title,
  subtitle,
  value,
  drawdown,
  count,
  accent,
}: {
  title: string;
  subtitle: string;
  value: number;
  drawdown: number;
  count: number;
  accent: "emerald" | "amber" | "blue";
}) {
  const accentClass = {
    emerald: "text-emerald-400",
    amber: "text-amber-300",
    blue: "text-blue-400",
  }[accent];

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-5">
      <div className="text-sm font-semibold text-white">{title}</div>
      <div className="mt-1 text-xs text-slate-500">{subtitle}</div>
      <div className={`mt-4 text-2xl font-bold ${accentClass}`}>
        {money(value)}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-800 pt-4 text-sm">
        <div>
          <div className="text-xs text-slate-500">Trades</div>
          <div className="mt-1 font-semibold text-slate-200">{count}</div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Max DD</div>
          <div className="mt-1 font-semibold text-red-400">{money(drawdown)}</div>
        </div>
      </div>
    </div>
  );
}
