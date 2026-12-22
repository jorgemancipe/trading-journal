"use client";

import { useEffect } from "react";
import { useTrades, type Trade } from "../context/TradesContext";
import TradeChart from "./TradeChart";
import TradeReview from "./TradeReview";

function money(value: number) {
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toFixed(2)}`;
}

/** Pop-up with a trade's chart and key numbers. Esc or the X closes it. */
export default function TradeChartModal({ trade: opened, onClose }: { trade: Trade; onClose: () => void }) {
  // Follow the saved version of the trade, so a saved review shows at once.
  const { trades } = useTrades();
  const trade = trades.find((item) => String(item.id) === String(opened.id)) || opened;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const profit = Number(trade.profit) || 0;
  const direction = String(trade.direction || (String(trade.side).toLowerCase() === "buy" ? "Long" : "Short"));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Chart for ${trade.symbol}`}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[95vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl"
      >
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{trade.symbol}</h2>
            <p className="text-sm text-slate-400">
              {direction} · {trade.quantity} · {String(trade.date).replace("T", " ").slice(0, 16)}
              {trade.exitDate ? ` → ${String(trade.exitDate).replace("T", " ").slice(0, 16)}` : ""}
            </p>
          </div>
          <div className="flex items-start gap-4">
            <div className="text-right text-sm">
              <div className="text-slate-400">
                Entry {Number(trade.entry).toFixed(2)} · Exit {Number(trade.exit).toFixed(2)}
              </div>
              <div className={`text-lg font-bold ${profit >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {money(profit)}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chart"
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:border-slate-500"
            >
              ✕
            </button>
          </div>
        </div>

        <TradeChart trade={trade} height={440} />

        <div className="mt-4">
          <TradeReview key={String(trade.id)} trade={trade} />
        </div>
      </div>
    </div>
  );
}
