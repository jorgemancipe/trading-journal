"use client";

import { useTrades } from "../context/TradesContext";

export default function Header() {
  const { trades } = useTrades();

  return (
    <div className="border-b border-slate-800 bg-slate-950 px-8 py-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">
            Trading Dashboard
          </h1>

          <p className="text-slate-400 mt-1">
            Analyze performance and review trades
          </p>
        </div>

        <div className="flex gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-400">
              Total Trades
            </div>

            <div className="text-xl font-bold text-white">
              {trades.length}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 py-3">
            <div className="text-xs text-slate-400">
              Status
            </div>

            <div className="text-green-400 font-bold">
              Active
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}