"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import { useTrades } from "../context/TradesContext";

type RiskSettings = {
  profitTarget: number;
  maxDD: number;
  dailyLimit: number;
};

const DEFAULT_SETTINGS: RiskSettings = {
  profitTarget: 5000,
  maxDD: -2000,
  dailyLimit: -1000,
};

function n(value: unknown): number {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return 0;
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? number
    : 0;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl bg-slate-800 p-4">
      <div className="text-xs text-gray-400">
        {label}
      </div>

      <div className="text-xl font-bold">
        {value}
      </div>
    </div>
  );
}

function loadRiskSettings(): RiskSettings {
  if (typeof window === "undefined") {
    return DEFAULT_SETTINGS;
  }

  try {
    const saved = localStorage.getItem(
      "riskSettings"
    );

    if (!saved) {
      return DEFAULT_SETTINGS;
    }

    const parsed: unknown = JSON.parse(saved);

    if (
      typeof parsed !== "object" ||
      parsed === null
    ) {
      return DEFAULT_SETTINGS;
    }

    const settings = parsed as Record<
      string,
      unknown
    >;

    const validNumber = (
      value: unknown,
      fallback: number
    ) => {
      if (
        value === null ||
        value === undefined ||
        value === ""
      ) {
        return fallback;
      }

      const number = Number(value);

      return Number.isFinite(number)
        ? number
        : fallback;
    };

    return {
      profitTarget: validNumber(
        settings.profitTarget,
        DEFAULT_SETTINGS.profitTarget
      ),

      maxDD: validNumber(
        settings.maxDD,
        DEFAULT_SETTINGS.maxDD
      ),

      dailyLimit: validNumber(
        settings.dailyLimit,
        DEFAULT_SETTINGS.dailyLimit
      ),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function RiskPanel() {
  const { trades } = useTrades();

  const [settings, setSettings] =
    useState<RiskSettings>(loadRiskSettings);

  const {
    profitTarget,
    maxDD: maxDDLimit,
    dailyLimit,
  } = settings;

  useEffect(() => {
    try {
      localStorage.setItem(
        "riskSettings",
        JSON.stringify(settings)
      );

      window.dispatchEvent(
        new Event("riskUpdated")
      );
    } catch (error) {
      console.warn(
        "Unable to save risk settings:",
        error
      );
    }
  }, [settings]);

  const stats = useMemo(() => {
    let netPnL = 0;
    let grossWins = 0;
    let grossLosses = 0;
    let wins = 0;
    let losses = 0;

    let largestWinner = 0;
    let largestLoser = 0;

    let equity = 0;
    let peak = 0;
    let drawdown = 0;

    let totalR = 0;
    let rTrades = 0;

    let longTrades = 0;
    let shortTrades = 0;

    let longWins = 0;
    let shortWins = 0;

    let longPnL = 0;
    let shortPnL = 0;

    let currentWinStreak = 0;
    let currentLossStreak = 0;

    let bestWinStreak = 0;
    let worstLossStreak = 0;

    const daily: Record<string, number> = {};

    const orderedTrades = [...trades].sort(
      (a, b) =>
        new Date(a.date).getTime() -
        new Date(b.date).getTime()
    );

    for (const trade of orderedTrades) {
      const profit = n(trade.profit);

      netPnL += profit;
      equity += profit;

      peak = Math.max(peak, equity);

      drawdown = Math.max(
        drawdown,
        peak - equity
      );

      largestWinner = Math.max(
        largestWinner,
        profit
      );

      largestLoser = Math.min(
        largestLoser,
        profit
      );

      if (profit > 0) {
        wins++;
        grossWins += profit;

        currentWinStreak++;
        currentLossStreak = 0;

        bestWinStreak = Math.max(
          bestWinStreak,
          currentWinStreak
        );
      }

      if (profit < 0) {
        losses++;
        grossLosses += Math.abs(profit);

        currentLossStreak++;
        currentWinStreak = 0;

        worstLossStreak = Math.max(
          worstLossStreak,
          currentLossStreak
        );
      }

      const risk = n(trade.risk);

      if (risk > 0) {
        totalR += profit / risk;
        rTrades++;
      }

      const side = String(
        trade.direction ||
          trade.side ||
          ""
      ).toLowerCase();

      if (
        side.includes("long") ||
        side.includes("buy")
      ) {
        longTrades++;
        longPnL += profit;

        if (profit > 0) {
          longWins++;
        }
      }

      if (
        side.includes("short") ||
        side.includes("sell")
      ) {
        shortTrades++;
        shortPnL += profit;

        if (profit > 0) {
          shortWins++;
        }
      }

      const day =
        typeof trade.date === "string"
          ? trade.date.slice(0, 10)
          : "";

      if (day) {
        daily[day] =
          (daily[day] || 0) + profit;
      }
    }

    const totalTrades = wins + losses;

    const winRate =
      totalTrades > 0
        ? (wins / totalTrades) * 100
        : 0;

    const longWinRate =
      longTrades > 0
        ? (longWins / longTrades) * 100
        : 0;

    const shortWinRate =
      shortTrades > 0
        ? (shortWins / shortTrades) * 100
        : 0;

    const avgWinner =
      wins > 0
        ? grossWins / wins
        : 0;

    const avgLoser =
      losses > 0
        ? grossLosses / losses
        : 0;

    const profitFactor =
      grossLosses > 0
        ? grossWins / grossLosses
        : 0;

    const expectancy =
      totalTrades > 0
        ? netPnL / totalTrades
        : 0;

    const avgR =
      rTrades > 0
        ? totalR / rTrades
        : 0;

    const recoveryFactor =
      drawdown > 0
        ? netPnL / drawdown
        : 0;

    const profitTargetProgress =
      profitTarget > 0
        ? (netPnL / profitTarget) * 100
        : 0;

    const targetRemaining = Math.max(
      profitTarget - netPnL,
      0
    );

    let greenDays = 0;
    let redDays = 0;

    Object.values(daily).forEach(
      (value) => {
        if (value >= 0) {
          greenDays++;
        } else {
          redDays++;
        }
      }
    );

    const today = new Date()
      .toISOString()
      .slice(0, 10);

    return {
      netPnL,
      totalTrades,
      winRate,
      avgWinner,
      avgLoser,
      profitFactor,
      expectancy,
      avgR,
      recoveryFactor,
      drawdown,
      largestWinner,
      largestLoser,
      bestWinStreak,
      worstLossStreak,
      greenDays,
      redDays,
      longWinRate,
      shortWinRate,
      longTrades,
      shortTrades,
      longPnL,
      shortPnL,
      profitTargetProgress,
      targetRemaining,
      todayPnL: daily[today] || 0,
    };
  }, [trades, profitTarget]);

  const dailyLimitAmount =
    Math.abs(dailyLimit);

  const todayLoss = Math.max(
    -stats.todayPnL,
    0
  );

  const dailyLossUsed =
    dailyLimitAmount > 0
      ? (todayLoss / dailyLimitAmount) * 100
      : 0;

  const dailyLossRemaining = Math.max(
    dailyLimitAmount - todayLoss,
    0
  );

  const dailyLossBarWidth = Math.min(
    Math.max(dailyLossUsed, 0),
    100
  );

  const dailyLossColor =
    dailyLossUsed >= 100
      ? "bg-red-500"
      : dailyLossUsed >= 80
        ? "bg-orange-500"
        : dailyLossUsed >= 50
          ? "bg-yellow-400"
          : "bg-emerald-500";

  const dailyLossTextColor =
    dailyLossUsed >= 100
      ? "text-red-400"
      : dailyLossUsed >= 80
        ? "text-orange-400"
        : dailyLossUsed >= 50
          ? "text-yellow-400"
          : "text-emerald-400";

  function updateSetting(
    key: keyof RiskSettings,
    value: number
  ) {
    setSettings((previous) => ({
      ...previous,
      [key]: Number.isFinite(value)
        ? value
        : 0,
    }));
  }

  return (
    <div className="space-y-6 rounded-xl bg-slate-900 p-6 text-white">
      <h2 className="text-xl font-bold">
        Professional Risk Analytics
      </h2>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div>
          <label htmlFor="profit-target">
            Profit Target
          </label>

          <input
            id="profit-target"
            type="number"
            value={profitTarget}
            onChange={(event) =>
              updateSetting(
                "profitTarget",
                Number(event.target.value)
              )
            }
            className="mt-1 w-full rounded bg-slate-800 p-2"
          />
        </div>

        <div>
          <label htmlFor="max-drawdown-limit">
            Max Drawdown Limit
          </label>

          <input
            id="max-drawdown-limit"
            type="number"
            value={maxDDLimit}
            onChange={(event) =>
              updateSetting(
                "maxDD",
                Number(event.target.value)
              )
            }
            className="mt-1 w-full rounded bg-slate-800 p-2"
          />
        </div>

        <div>
          <label htmlFor="daily-loss-limit">
            Daily Loss Limit
          </label>

          <input
            id="daily-loss-limit"
            type="number"
            value={dailyLimit}
            onChange={(event) =>
              updateSetting(
                "dailyLimit",
                Number(event.target.value)
              )
            }
            className="mt-1 w-full rounded bg-slate-800 p-2"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <Metric
          label="Net P&L"
          value={formatCurrency(stats.netPnL)}
        />

        <Metric
          label="Win Rate"
          value={`${stats.winRate.toFixed(1)}%`}
        />

        <Metric
          label="Profit Factor"
          value={stats.profitFactor.toFixed(2)}
        />

        <Metric
          label="Expectancy"
          value={formatCurrency(stats.expectancy)}
        />

        <Metric
          label="Avg R"
          value={stats.avgR.toFixed(2)}
        />

        <Metric
          label="Recovery Factor"
          value={stats.recoveryFactor.toFixed(2)}
        />

        <div className="col-span-2 rounded-xl bg-slate-800 p-5 md:col-span-6">
          <div className="mb-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-gray-400">
                Profit Target Progress
              </div>

              <div className="mt-1 text-xl font-bold">
                {formatCurrency(stats.netPnL)} /{" "}
                {formatCurrency(profitTarget)}
              </div>
            </div>

            <div className="text-right">
              <div className="text-2xl font-bold text-emerald-400">
                {stats.profitTargetProgress.toFixed(1)}%
              </div>

              <div className="text-xs text-gray-400">
                {stats.targetRemaining > 0
                  ? `${formatCurrency(
                      stats.targetRemaining
                    )} remaining`
                  : "Target Reached"}
              </div>
            </div>
          </div>

          <div className="h-4 w-full overflow-hidden rounded-full bg-slate-700">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-500"
              style={{
                width: `${Math.min(
                  Math.max(
                    stats.profitTargetProgress,
                    0
                  ),
                  100
                )}%`,
              }}
            />
          </div>
        </div>

        <div className="col-span-2 rounded-xl bg-slate-800 p-5 md:col-span-6">
          <div className="mb-3 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-gray-400">
                Daily Loss Limit
              </div>

              <div
                className={`mt-1 text-xl font-bold ${
                  stats.todayPnL < 0
                    ? "text-red-400"
                    : stats.todayPnL > 0
                      ? "text-emerald-400"
                      : "text-white"
                }`}
              >
                Today:{" "}
                {formatCurrency(stats.todayPnL)}
              </div>

              <div className="mt-1 text-xs text-gray-400">
                Limit:{" "}
                {formatCurrency(
                  -dailyLimitAmount
                )}
              </div>
            </div>

            <div className="text-right">
              <div
                className={`text-2xl font-bold ${dailyLossTextColor}`}
              >
                {dailyLossUsed.toFixed(1)}%
              </div>

              <div className="text-xs text-gray-400">
                {dailyLossUsed >= 100
                  ? "Daily Limit Reached"
                  : `${formatCurrency(
                      dailyLossRemaining
                    )} remaining`}
              </div>
            </div>
          </div>

          <div className="h-4 w-full overflow-hidden rounded-full bg-slate-700">
            <div
              className={`h-full rounded-full transition-all duration-500 ${dailyLossColor}`}
              style={{
                width: `${dailyLossBarWidth}%`,
              }}
            />
          </div>

          <div className="mt-2 flex justify-between text-xs text-slate-500">
            <span>Safe</span>
            <span>50%</span>
            <span>80%</span>
            <span>Limit</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <Metric
          label="Largest Winner"
          value={formatCurrency(
            stats.largestWinner
          )}
        />

        <Metric
          label="Largest Loser"
          value={formatCurrency(
            stats.largestLoser
          )}
        />

        <Metric
          label="Max Drawdown"
          value={formatCurrency(
            stats.drawdown
          )}
        />

        <Metric
          label="Avg Winner"
          value={formatCurrency(
            stats.avgWinner
          )}
        />

        <Metric
          label="Avg Loser"
          value={formatCurrency(
            stats.avgLoser
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Metric
          label="Best Win Streak"
          value={String(
            stats.bestWinStreak
          )}
        />

        <Metric
          label="Worst Loss Streak"
          value={String(
            stats.worstLossStreak
          )}
        />

        <Metric
          label="Long Win Rate"
          value={`${stats.longWinRate.toFixed(1)}%`}
        />

        <Metric
          label="Short Win Rate"
          value={`${stats.shortWinRate.toFixed(1)}%`}
        />

        <Metric
          label="Long P&L"
          value={formatCurrency(
            stats.longPnL
          )}
        />

        <Metric
          label="Short P&L"
          value={formatCurrency(
            stats.shortPnL
          )}
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <Metric
          label="Green Days"
          value={String(
            stats.greenDays
          )}
        />

        <Metric
          label="Red Days"
          value={String(
            stats.redDays
          )}
        />
      </div>
    </div>
  );
}