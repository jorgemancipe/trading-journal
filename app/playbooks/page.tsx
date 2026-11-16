"use client";

import { useMemo, useState } from "react";
import { useTrades } from "../context/TradesContext";

type Playbook = {
  name: string;
  description: string;
  rules: string;
};

const defaultPlaybooks: Playbook[] = [
  {
    name: "ORB",
    description: "Opening Range Breakout",
    rules:
      "Trade a confirmed break of the opening range with volume and disciplined risk.",
  },
  {
    name: "Momentum",
    description: "Momentum continuation",
    rules:
      "Focus on strong relative volume, clean continuation, and controlled entries.",
  },
  {
    name: "VWAP Reversion",
    description: "VWAP mean-reversion setup",
    rules:
      "Look for extended price action returning toward VWAP with confirmation.",
  },
];

export default function PlaybooksPage() {
  const { trades } = useTrades() as any;

  const [selectedPlaybook, setSelectedPlaybook] =
    useState<string>("ALL");

  function n(value: any) {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  }

  const strategies = useMemo(() => {
    const names = new Set<string>();

    defaultPlaybooks.forEach((playbook) => {
      names.add(playbook.name);
    });

    trades.forEach((trade: any) => {
      const strategy = String(trade.strategy || "").trim();

      if (
        strategy &&
        strategy.toUpperCase() !== "IMPORT"
      ) {
        names.add(strategy);
      }
    });

    return Array.from(names).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [trades]);

  const strategyStats = useMemo(() => {
    return strategies.map((strategy) => {
      const matchingTrades = trades.filter(
        (trade: any) =>
          String(trade.strategy || "")
            .trim()
            .toLowerCase() ===
          strategy.toLowerCase()
      );

      let pnl = 0;
      let wins = 0;
      let losses = 0;
      let totalRisk = 0;

      matchingTrades.forEach((trade: any) => {
        const profit = n(trade.profit);
        const risk = Math.abs(n(trade.risk));

        pnl += profit;
        totalRisk += risk;

        if (profit > 0) wins++;
        if (profit < 0) losses++;
      });

      const total = matchingTrades.length;

      const winRate =
        total > 0
          ? (wins / total) * 100
          : 0;

      const avgR =
        totalRisk > 0
          ? pnl / totalRisk
          : 0;

      return {
        strategy,
        total,
        wins,
        losses,
        pnl,
        winRate,
        avgR,
      };
    });
  }, [trades, strategies]);

  const visibleStrategies =
    selectedPlaybook === "ALL"
      ? strategyStats
      : strategyStats.filter(
          (item) =>
            item.strategy === selectedPlaybook
        );

  function findPlaybook(strategy: string) {
    return defaultPlaybooks.find(
      (playbook) =>
        playbook.name.toLowerCase() ===
        strategy.toLowerCase()
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-7xl space-y-6">

        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-bold">
              Playbooks
            </h1>

            <p className="mt-1 text-slate-400">
              Define your trading setups and measure
              performance by strategy.
            </p>
          </div>

          <select
            value={selectedPlaybook}
            onChange={(event) =>
              setSelectedPlaybook(
                event.target.value
              )
            }
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm text-white outline-none focus:border-emerald-500"
          >
            <option value="ALL">
              All Playbooks
            </option>

            {strategies.map((strategy) => (
              <option
                key={strategy}
                value={strategy}
              >
                {strategy}
              </option>
            ))}
          </select>
        </div>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleStrategies.map((item) => {
            const playbook = findPlaybook(
              item.strategy
            );

            return (
              <div
                key={item.strategy}
                className="rounded-2xl border border-slate-800 bg-slate-900 p-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold text-white">
                      {item.strategy}
                    </h2>

                    <p className="mt-1 text-sm text-slate-400">
                      {playbook?.description ||
                        "Custom strategy"}
                    </p>
                  </div>

                  <div
                    className={[
                      "rounded-lg px-2.5 py-1 text-xs font-bold",
                      item.pnl > 0
                        ? "bg-emerald-500/10 text-emerald-400"
                        : item.pnl < 0
                          ? "bg-red-500/10 text-red-400"
                          : "bg-slate-800 text-slate-400",
                    ].join(" ")}
                  >
                    {item.total} Trades
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3">
                  <Metric
                    label="Net P&L"
                    value={`${item.pnl >= 0 ? "+" : ""}${item.pnl.toFixed(
                      2
                    )}`}
                    color={
                      item.pnl >= 0
                        ? "text-emerald-400"
                        : "text-red-400"
                    }
                  />

                  <Metric
                    label="Win Rate"
                    value={`${item.winRate.toFixed(
                      1
                    )}%`}
                    color="text-sky-400"
                  />

                  <Metric
                    label="Wins"
                    value={String(item.wins)}
                    color="text-emerald-400"
                  />

                  <Metric
                    label="Losses"
                    value={String(item.losses)}
                    color="text-red-400"
                  />
                </div>

                <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Playbook Rules
                  </div>

                  <p className="mt-2 text-sm leading-6 text-slate-300">
                    {playbook?.rules ||
                      "Add detailed entry, exit, and risk rules for this strategy later."}
                  </p>
                </div>
              </div>
            );
          })}
        </section>

        {visibleStrategies.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-700 p-10 text-center text-slate-500">
            No strategy data is available yet.
          </div>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="text-lg font-semibold">
            Playbook Management
          </h2>

          <p className="mt-1 text-sm text-slate-400">
            Strategy creation and editing will be
            connected to persistent user storage
            later.
          </p>

          <button
            type="button"
            disabled
            className="mt-4 rounded-lg bg-emerald-400 px-5 py-2.5 font-semibold text-slate-950 opacity-50"
          >
            Add Playbook
          </button>
        </section>
      </div>
    </main>
  );
}

function Metric({
  label,
  value,
  color = "text-white",
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
      <div className="text-xs text-slate-500">
        {label}
      </div>

      <div
        className={`mt-1 text-lg font-bold ${color}`}
      >
        {value}
      </div>
    </div>
  );
}