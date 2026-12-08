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
    trades.reduce((sum, trade) => sum + trade.profit / Number(trade.risk), 0) /
    trades.length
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
  const riskQualifiedDrawdown = maxDDFromEquity(equityCurve(riskQualifiedTrades));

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

    if (regime === "DANGER" || regime === "INSUFFICIENT R DATA") return "F";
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

  const width = Math.max(pointsA.length, pointsAB.length, pointsAll.length, 1);

  const finalA = curveA[curveA.length - 1] ?? 0;
  const finalAB = curveAB[curveAB.length - 1] ?? 0;
  const finalAll = curveAll[curveAll.length - 1] ?? 0;

  const ddA = maxDDFromEquity(curveA);
  const ddAB = maxDDFromEquity(curveAB);
  const ddAll = maxDDFromEquity(curveAll);

  return (
    <main className="min-h-screen max-w-6xl bg-gray-50 p-8 text-gray-900">
      <h1 className="mb-6 text-3xl font-bold">📈 A-Only Equity</h1>

      <div className="mb-6 rounded border bg-white p-4">
        <h2 className="mb-2 font-semibold">Context</h2>
        <div>Regime: {regime}</div>
        <div className="mt-1 text-sm text-gray-600">
          Allowed strategies: {allowedStrategies.length ? allowedStrategies.join(", ") : "None"}
        </div>
        <div className="mt-3 text-sm text-gray-700">
          Account trades: <strong>{allTrades.length}</strong> · Trades with valid R data:{" "}
          <strong>{riskQualifiedTrades.length}</strong> · Trades missing risk data:{" "}
          <strong>{missingRiskCount}</strong>
        </div>
        {!hasRiskData && allTrades.length > 0 && (
          <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            Account totals use all imported trades. A/B grading is unavailable until trades contain a positive risk value.
          </div>
        )}
      </div>

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card
          title="A-Only (R-qualified)"
          color="text-green-700"
          final={finalA}
          dd={ddA}
          count={aTrades.length}
        />
        <Card
          title="A + B (R-qualified)"
          color="text-yellow-700"
          final={finalAB}
          dd={ddAB}
          count={abTrades.length}
        />
        <Card
          title="All Account Trades"
          color="text-blue-700"
          final={finalAll}
          dd={ddAll}
          count={allTrades.length}
        />
      </div>

      <div className="rounded border bg-white p-4">
        <h2 className="mb-2 font-semibold">Equity Curves (Normalized)</h2>

        <div className="mb-3 flex gap-4 text-sm">
          <span className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 bg-green-600" />
            A-Only
          </span>
          <span className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 bg-yellow-500" />
            A + B
          </span>
          <span className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 bg-blue-600" />
            All Account Trades
          </span>
        </div>

        <svg viewBox={`0 0 ${width} 100`} className="h-56 w-full" preserveAspectRatio="none">
          <polyline
            points={pointsAttr(pointsAll)}
            fill="none"
            stroke="#2563eb"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={pointsAttr(pointsAB)}
            fill="none"
            stroke="#eab308"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={pointsAttr(pointsA)}
            fill="none"
            stroke="#16a34a"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div className="mt-3 grid gap-2 text-sm text-gray-700 sm:grid-cols-3">
          <div>All-trade P&amp;L: <strong>{money(finalAll)}</strong></div>
          <div>All-trade max drawdown: <strong>{money(ddAll)}</strong></div>
          <div>All-trade count: <strong>{allTrades.length}</strong></div>
        </div>

        <p className="mt-3 text-xs text-gray-500">
          Curves are normalized from 0 to 100 to compare shape and drawdown rather than absolute dollars.
        </p>
      </div>
    </main>
  );
}

function Card({
  title,
  color,
  final,
  dd,
  count,
}: {
  title: string;
  color: string;
  final: number;
  dd: number;
  count: number;
}) {
  return (
    <div className="rounded border bg-white p-4">
      <div className="text-sm text-gray-500">{title}</div>
      <div className={`text-2xl font-semibold ${color}`}>{money(final)}</div>
      <div className="mt-2 text-sm text-gray-700">Trades: {count}</div>
      <div className="mt-1 text-sm text-red-700">Max DD: {money(dd)}</div>
    </div>
  );
}
