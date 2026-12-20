"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Trade } from "../context/TradesContext";
import {
  chartSymbol,
  newYorkToday,
  parseTradeTime,
  shiftDay,
} from "../../lib/marketTime";
import { ema, vwap } from "../../lib/indicators";

/**
 * Candlestick chart of a trade with entry/exit arrows (New York time).
 * Candles come from /api/candles. For options, the underlying stock is
 * charted and the arrows mark when the option was entered and exited.
 */

type Interval = "1m" | "5m" | "15m" | "1d";

type Bar = {
  time: number | string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type Result = {
  key: string;
  bars?: Bar[];
  error?: string;
  notConfigured?: boolean;
};

const INTERVALS: { value: Interval; label: string; maxDays: number }[] = [
  { value: "1m", label: "1m", maxDays: 7 },
  { value: "5m", label: "5m", maxDays: 20 },
  { value: "15m", label: "15m", maxDays: 45 },
  { value: "1d", label: "D", maxDays: 800 },
];

type IndicatorKey = "vwap" | "ema9" | "ema20";

const INDICATORS: { key: IndicatorKey; label: string; color: string; intradayOnly?: boolean }[] = [
  { key: "vwap", label: "VWAP", color: "#facc15", intradayOnly: true },
  { key: "ema9", label: "EMA 9", color: "#22d3ee" },
  { key: "ema20", label: "EMA 20", color: "#c084fc" },
];

const INDICATOR_STORAGE = "edgelog.chartIndicators";

function loadIndicators(): Record<IndicatorKey, boolean> {
  const all = { vwap: true, ema9: true, ema20: true };
  try {
    const saved = JSON.parse(window.localStorage.getItem(INDICATOR_STORAGE) || "null");
    if (saved && typeof saved === "object") {
      return {
        vwap: saved.vwap !== false,
        ema9: saved.ema9 !== false,
        ema20: saved.ema20 !== false,
      };
    }
  } catch {
    // Storage unavailable: show all.
  }
  return all;
}

function daysBetween(from: string, to: string) {
  return (new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000;
}

function money(value: number) {
  return value >= 100 ? value.toFixed(2) : value.toFixed(value >= 1 ? 2 : 4);
}

export default function TradeChart({ trade, height = 380 }: { trade: Trade; height?: number }) {
  const container = useRef<HTMLDivElement>(null);
  const { symbol, isOption } = chartSymbol(String(trade.symbol));
  const entry = useMemo(() => parseTradeTime(trade.date), [trade.date]);
  const exit = useMemo(() => parseTradeTime(trade.exitDate), [trade.exitDate]);
  const lastDay = exit?.day && entry && exit.day > entry.day ? exit.day : entry?.day || "";
  const spanDays = entry ? daysBetween(entry.day, lastDay) : 0;

  const defaultInterval: Interval = !entry?.hasTime
    ? "1d"
    : spanDays === 0
      ? "1m"
      : spanDays <= 5
        ? "5m"
        : spanDays <= 40
          ? "15m"
          : "1d";

  const [interval, setInterval] = useState<Interval>(defaultInterval);
  const [shown, setShown] = useState<Record<IndicatorKey, boolean>>(loadIndicators);
  const showVwap = shown.vwap && interval !== "1d";
  const showEma9 = shown.ema9;
  const showEma20 = shown.ema20;

  function toggleIndicator(key: IndicatorKey) {
    setShown((current) => {
      const next = { ...current, [key]: !current[key] };
      try {
        window.localStorage.setItem(INDICATOR_STORAGE, JSON.stringify(next));
      } catch {
        // Not saved; the choice still applies now.
      }
      return next;
    });
  }

  // Intervals that can show the whole trade.
  const usable = INTERVALS.filter((item) => item.value === "1d" || (entry?.hasTime && spanDays <= item.maxDays));

  // Date range to load (plain strings, so effects only re-run on real changes).
  let rangeFrom = "";
  let rangeTo = "";
  if (entry) {
    if (interval === "1d") {
      const today = newYorkToday();
      const to = shiftDay(lastDay, 10);
      rangeFrom = shiftDay(entry.day, -120);
      rangeTo = to > today ? today : to;
    } else {
      rangeFrom = entry.day;
      rangeTo = lastDay;
    }
  }

  const requestKey = rangeFrom ? `${symbol}|${interval}|${rangeFrom}|${rangeTo}` : "";
  const [result, setResult] = useState<Result | null>(null);
  const loading = Boolean(requestKey) && result?.key !== requestKey;

  // Load candles.
  useEffect(() => {
    if (!requestKey) return;
    let cancelled = false;
    const params = new URLSearchParams({ symbol, interval, from: rangeFrom, to: rangeTo });

    fetch(`/api/candles?${params.toString()}`)
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          bars?: Bar[];
          error?: string;
          configured?: boolean;
        };
        if (cancelled) return;
        setResult({
          key: requestKey,
          bars: response.ok ? data.bars || [] : undefined,
          error: response.ok ? undefined : data.error || "Could not load the chart.",
          notConfigured: data.configured === false,
        });
      })
      .catch(() => {
        if (!cancelled) setResult({ key: requestKey, error: "Could not load the chart." });
      });

    return () => {
      cancelled = true;
    };
  }, [requestKey, rangeFrom, rangeTo, symbol, interval]);

  // Draw the chart.
  const bars = result?.key === requestKey ? result.bars : undefined;

  useEffect(() => {
    if (!container.current || !bars || bars.length === 0) return;
    let disposed = false;
    let cleanup = () => {};

    void import("lightweight-charts").then((lib) => {
      if (disposed || !container.current) return;

      const chart = lib.createChart(container.current, {
        autoSize: true,
        layout: { background: { color: "transparent" }, textColor: "#94a3b8" },
        grid: { vertLines: { color: "#1e293b" }, horzLines: { color: "#1e293b" } },
        rightPriceScale: { borderColor: "#334155" },
        timeScale: { borderColor: "#334155", timeVisible: interval !== "1d", secondsVisible: false },
        crosshair: { mode: lib.CrosshairMode.Normal },
      });

      // Stocks: keep the entry/exit prices on screen even if the candles
      // never reach them (e.g. a fill outside the data vendor's bars).
      const keep = isOption
        ? []
        : [trade.entry, trade.open ? 0 : trade.exit].filter((price) => price > 0);

      const candles = chart.addSeries(lib.CandlestickSeries, {
        upColor: "#10b981",
        downColor: "#ef4444",
        borderVisible: false,
        wickUpColor: "#10b981",
        wickDownColor: "#ef4444",
        autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
          const info = original();
          if (!info?.priceRange || keep.length === 0) return info;
          const min = Math.min(info.priceRange.minValue, ...keep);
          const max = Math.max(info.priceRange.maxValue, ...keep);
          const pad = (max - min) * 0.04;
          return { ...info, priceRange: { minValue: min - pad, maxValue: max + pad } };
        },
      });
      candles.setData(bars as never);
      // Leave the bottom fifth for volume so arrows never sit on it.
      candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });

      const volume = chart.addSeries(lib.HistogramSeries, {
        priceScaleId: "",
        priceFormat: { type: "volume" },
        color: "#334155",
      });
      volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      volume.setData(
        bars.map((bar) => ({
          time: bar.time,
          value: bar.volume,
          color: bar.close >= bar.open ? "rgba(16,185,129,0.22)" : "rgba(239,68,68,0.22)",
        })) as never
      );

      // Indicators (thin lines, no price labels so they never hide Entry/Exit).
      const indicatorLine = (points: { time: number | string; value: number }[], color: string, width: 1 | 2) => {
        if (points.length === 0) return;
        const series = chart.addSeries(lib.LineSeries, {
          color,
          lineWidth: width,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          // Indicators follow the candles' scale instead of stretching it.
          autoscaleInfoProvider: () => null,
        });
        series.setData(points as never);
      };
      if (showVwap) indicatorLine(vwap(bars), "#facc15", 2);
      if (showEma9) indicatorLine(ema(bars, 9), "#22d3ee", 1);
      if (showEma20) indicatorLine(ema(bars, 20), "#c084fc", 1);

      // Snap a time to the bar that contains it.
      const barTime = (seconds: number, day: string): number | string | null => {
        if (interval === "1d") return bars.some((bar) => bar.time === day) ? day : null;
        let found: number | null = null;
        for (const bar of bars) {
          if ((bar.time as number) <= seconds) found = bar.time as number;
          else break;
        }
        return found;
      };

      const long = String(trade.direction || trade.side || "").toLowerCase().startsWith("l") ||
        String(trade.side || "").toLowerCase() === "buy";
      const qty = `${trade.quantity}${isOption ? " ct" : ""}`;
      const markers: object[] = [];

      const addMarker = (
        point: ReturnType<typeof parseTradeTime>,
        buy: boolean,
        price: number,
        label: string
      ) => {
        if (!point || (!point.hasTime && interval !== "1d")) return;
        const time = barTime(point.chartSeconds, point.day);
        if (time === null) return;
        markers.push({
          time,
          // Stocks: exactly at the fill price. Options: above/below the bar
          // (the option price is not on the stock's price scale).
          ...(isOption || interval === "1d"
            ? { position: buy ? "belowBar" : "aboveBar" }
            : { position: buy ? "atPriceBottom" : "atPriceTop", price }),
          color: buy ? "#10b981" : "#ef4444",
          shape: buy ? "arrowUp" : "arrowDown",
          text: label,
        });
      };

      addMarker(entry, long, trade.entry, `${long ? "Buy" : "Short"} ${qty} @ ${money(trade.entry)}`);
      if (!trade.open) {
        addMarker(exit, !long, trade.exit, `${long ? "Sell" : "Cover"} @ ${money(trade.exit)}`);
      }
      markers.sort((a, b) => String((a as { time: unknown }).time).localeCompare(String((b as { time: unknown }).time), undefined, { numeric: true }));
      lib.createSeriesMarkers(candles, markers as never);

      // Price lines (stocks only — option prices are a different scale).
      if (!isOption) {
        const line = (price: number | undefined, color: string, title: string, style = 2) => {
          if (price && price > 0) {
            candles.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title });
          }
        };
        line(trade.entry, "#10b981", "Entry");
        if (!trade.open) line(trade.exit, "#f59e0b", "Exit");
        line(trade.stop, "#ef4444", "Stop", 0);
        line(trade.target, "#38bdf8", "Target", 0);
      }

      // Zoom to the trade on intraday charts.
      if (interval !== "1d" && entry?.hasTime) {
        const start = entry.chartSeconds - 45 * 60;
        const end = (exit?.hasTime ? exit.chartSeconds : entry.chartSeconds) + 45 * 60;
        try {
          chart.timeScale().setVisibleRange({ from: start as never, to: end as never });
        } catch {
          chart.timeScale().fitContent();
        }
      } else {
        chart.timeScale().fitContent();
      }

      cleanup = () => chart.remove();
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [bars, interval, trade, entry, exit, isOption, showVwap, showEma9, showEma20]);

  if (!entry) {
    return <p className="text-sm text-slate-400">This trade has no valid date to chart.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-slate-400">
          <span className="font-semibold text-slate-200">{symbol}</span>
          {isOption && <span> · underlying of {String(trade.symbol)}</span>}
          <span> · New York time</span>
        </div>
        <div className="flex gap-1" role="group" aria-label="Chart interval">
          {INTERVALS.map((item) => {
            const enabled = usable.some((u) => u.value === item.value);
            return (
              <button
                key={item.value}
                type="button"
                disabled={!enabled}
                onClick={() => setInterval(item.value)}
                aria-pressed={interval === item.value}
                title={enabled ? undefined : "Needs a trade with entry/exit times within the range of this interval"}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                  interval === item.value
                    ? "bg-emerald-500 text-slate-950"
                    : "border border-slate-700 text-slate-300 hover:border-emerald-500/60 disabled:opacity-40"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Indicators">
        {INDICATORS.map((item) => {
          const disabled = item.intradayOnly && interval === "1d";
          const on = shown[item.key] && !disabled;
          return (
            <button
              key={item.key}
              type="button"
              disabled={disabled}
              onClick={() => toggleIndicator(item.key)}
              aria-pressed={on}
              title={disabled ? "VWAP is an intraday indicator" : on ? `Hide ${item.label}` : `Show ${item.label}`}
              className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${
                on ? "border-slate-600 text-slate-200" : "border-slate-800 text-slate-500"
              } disabled:opacity-40`}
            >
              <span
                className="inline-block h-0.5 w-3 rounded"
                style={{ backgroundColor: on ? item.color : "#475569" }}
              />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="relative rounded-xl border border-slate-800 bg-slate-950" style={{ height }}>
        <div ref={container} className="absolute inset-0" />
        {(loading || result?.error || (bars && bars.length === 0)) && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-400">
            {loading
              ? "Loading chart..."
              : result?.notConfigured
                ? "Charts are not set up yet: add MASSIVE_API_KEY in Vercel (see docs/CHARTS_SETUP.md)."
                : result?.error || `No price data for ${symbol} in this range.`}
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500">
        {isOption
          ? "Arrows mark when the option was opened and closed."
          : "Arrows sit at your average fill price."}{" "}
        {!exit?.hasTime && !trade.open && entry.hasTime
          ? "The exit time was not recorded for this trade, so only the exit price line is shown."
          : ""}
        {!entry.hasTime ? "This trade has no time of day, so only the daily chart is available." : ""}
      </p>
    </div>
  );
}
