"use client";

import { useMemo } from "react";

import { brokerKey, brokerName, isPaperTrade } from "../../lib/accountView";
import { useTrades, type Trade } from "../context/TradesContext";

function money(value: number) {
  return value.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function summarize(trades: Trade[]) {
  const closed = trades.filter((trade) => !trade.open);
  const profits = closed.map((trade) => Number(trade.profit) || 0);
  const wins = profits.filter((value) => value > 0);
  const losses = profits.filter((value) => value < 0);
  const won = wins.reduce((sum, value) => sum + value, 0);
  const lost = -losses.reduce((sum, value) => sum + value, 0);

  return {
    trades: closed.length,
    net: won - lost,
    winRate: closed.length ? (wins.length / closed.length) * 100 : null,
    averageWin: wins.length ? won / wins.length : null,
    averageLoss: losses.length ? -lost / losses.length : null,
    profitFactor: lost > 0 ? won / lost : null,
  };
}

/** Real accounts side by side, one row per broker. Practice is never included. */
export default function BrokerSummary() {
  const { allTrades, view, setView } = useTrades();

  const { rows, total } = useMemo(() => {
    const real = allTrades.filter((trade) => !isPaperTrade(trade));
    const groups = new Map<string, Trade[]>();
    for (const trade of real) {
      const key = brokerKey(trade);
      groups.set(key, [...(groups.get(key) || []), trade]);
    }
    return {
      rows: [...groups]
        .map(([key, trades]) => ({ key, ...summarize(trades) }))
        .sort((a, b) => b.trades - a.trades),
      total: summarize(real),
    };
  }, [allTrades]);

  if (!(view === "real" || view.startsWith("real:")) || rows.length === 0) return null;

  const cells = (row: ReturnType<typeof summarize>) => (
    <>
      <td className="px-3 py-3 text-right tabular-nums">{row.trades}</td>
      <td className={`px-3 py-3 text-right font-semibold tabular-nums ${row.net >= 0 ? "text-emerald-400" : "text-red-400"}`}>
        {money(row.net)}
      </td>
      <td className="px-3 py-3 text-right tabular-nums">{row.winRate === null ? "-" : `${row.winRate.toFixed(1)}%`}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.averageWin === null ? "-" : money(row.averageWin)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.averageLoss === null ? "-" : money(row.averageLoss)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.profitFactor === null ? "-" : row.profitFactor.toFixed(2)}</td>
    </>
  );

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold text-white">Real accounts by broker</h2>
      <p className="mt-1 text-sm text-slate-400">
        Closed trades only. Click a broker to see only its trades on every page.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm text-slate-200">
          <thead>
            <tr className="border-b border-slate-700 text-slate-400">
              <th className="px-3 py-2 text-left font-medium">Broker</th>
              <th className="px-3 py-2 text-right font-medium">Trades</th>
              <th className="px-3 py-2 text-right font-medium">Net P&amp;L</th>
              <th className="px-3 py-2 text-right font-medium">Win rate</th>
              <th className="px-3 py-2 text-right font-medium">Average win</th>
              <th className="px-3 py-2 text-right font-medium">Average loss</th>
              <th className="px-3 py-2 text-right font-medium">Profit factor</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const id = `real:${row.key}`;
              return (
                <tr key={row.key} className={`border-b border-slate-800 ${view === id ? "bg-emerald-400/10" : ""}`}>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => setView(view === id ? "real" : id)}
                      className="font-semibold text-emerald-300 hover:underline"
                    >
                      {brokerName(row.key)}
                    </button>
                  </td>
                  {cells(row)}
                </tr>
              );
            })}
            <tr className="font-semibold">
              <td className="px-3 py-3">All real accounts</td>
              {cells(total)}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
