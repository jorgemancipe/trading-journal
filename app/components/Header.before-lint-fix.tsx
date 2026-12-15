"use client";

import { useTrades } from "../context/TradesContext";

export default function Header() {
  const { trades } = useTrades();

  const totalTrades = trades.length;

  const netPnl = trades.reduce(
    (sum, trade: any) => sum + Number(trade.profit || 0),
    0
  );

  const wins = trades.filter(
    (trade: any) => Number(trade.profit) > 0
  ).length;

  const winRate =
    totalTrades > 0
      ? ((wins / totalTrades) * 100).toFixed(1)
      : "0.0";

  return (
    <div className="border-b border-slate-800 bg-slate-950 px-8 py-6">
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-3xl font-bold text-white">
            Trading Dashboard
          </h1>

          <p className="text-slate-400 mt-1">
            Analyze performance and review trades
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Metric
            label="Net P&L"
            value={netPnl.toFixed(2)}
            color={
              netPnl >= 0
                ? "text-green-400"
                : "text-red-400"
            }
          />

          <Metric
            label="Win Rate"
            value={`${winRate}%`}
            color="text-blue-400"
          />

          <Metric
            label="Total Trades"
            value={String(totalTrades)}
            color="text-white"
          />

          <Metric
            label="Status"
            value="Active"
            color="text-green-400"
          />
        </div>
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
      <div className="text-xs text-slate-400">
        {label}
      </div>

      <div className={`text-xl font-bold mt-1 ${color}`}>
        {value}
      </div>
    </div>
  );
}