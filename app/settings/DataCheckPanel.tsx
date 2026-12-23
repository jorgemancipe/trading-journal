"use client";

import { useMemo, useState } from "react";

import { isPaperTrade } from "../../lib/accountView";
import { findExtraCopies, findMiscalculated, findReplaced, findUnfinished } from "../../lib/tradeCheck";
import { useTrades, type Trade } from "../context/TradesContext";
import { downloadFullBackup } from "./BackupPanel";

const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
const total = (trades: Trade[]) => trades.reduce((sum, trade) => sum + (Number(trade.profit) || 0), 0);

/** Finds what makes totals wrong, shows it, and fixes it after a backup. */
export default function DataCheckPanel() {
  const { allTrades, fixTrades, storageLoaded, syncing } = useTrades();
  const [backedUp, setBackedUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const { copies, wrong, replaced, unfinished } = useMemo(() => {
    const extra = findExtraCopies(allTrades);
    const extraIds = new Set(extra.map((item) => item.extra.id));
    const kept = allTrades.filter((trade) => !extraIds.has(trade.id));

    // One line per trade, with how many extra copies it has.
    const byKeep = new Map<Trade, number>();
    for (const item of extra) byKeep.set(item.keep, (byKeep.get(item.keep) || 0) + 1);

    const outdated = findReplaced(kept);
    const outdatedIds = new Set(outdated.map((item) => item.trade.id));

    return {
      replaced: outdated,
      copies: { lines: [...byKeep], count: extra.length, profit: total(extra.map((item) => item.extra)) },
      wrong: findMiscalculated(kept),
      unfinished: findUnfinished(kept).filter((trade) => !outdatedIds.has(trade.id)),
    };
  }, [allTrades]);

  const change = wrong.reduce((sum, item) => sum + item.net - (Number(item.trade.profit) || 0), 0);
  const fixable = copies.count + wrong.length + replaced.length;

  async function backup() {
    setBusy(true);
    setError("");
    try {
      const counts = await downloadFullBackup(setStatus);
      setBackedUp(true);
      setStatus(`Backup downloaded with ${counts.trades} trades. Keep that file. You can fix the trades now.`);
    } catch (problem) {
      setStatus("");
      setError(problem instanceof Error ? problem.message : "The backup failed.");
    } finally {
      setBusy(false);
    }
  }

  async function fix() {
    if (
      !window.confirm(
        "Do this now?\n\n" +
          (copies.count ? `- Remove ${copies.count} extra copies (one copy of every trade stays)\n` : "") +
          (replaced.length ? `- Remove ${replaced.length} old unfinished trade(s) you imported again\n` : "") +
          (wrong.length ? `- Correct the profit of ${wrong.length} trades\n` : "") +
          "\nRemoved trades can only come back from your backup file."
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    setStatus("Fixing trades. Keep this page open...");
    const result = await fixTrades();
    setBusy(false);
    setStatus(`Removed ${result.removed} records and corrected ${result.corrected} trades.`);
    if (!result.success) setError(result.error || "Not everything was fixed.");
  }

  const cell = "px-3 py-2";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Trade check</h2>
      <p className="mt-1 text-sm text-slate-400">
        Looks for records that make your totals wrong. Nothing changes until you press the fix button.
      </p>

      {!storageLoaded ? (
        <p className="mt-4 text-sm text-slate-400">Checking your trades...</p>
      ) : (
        <div className="mt-5 space-y-6 text-sm">
          {fixable === 0 && (
            <p className="text-emerald-300">No extra copies, old unfinished trades or wrong profits found in {allTrades.length} trades.</p>
          )}

          {copies.count > 0 && (
            <div>
              <h3 className="font-semibold text-white">
                {copies.count} extra copies, adding {money(copies.profit)} that isn&apos;t real
              </h3>
              <p className="mt-1 text-slate-400">The same trade, saved more than once. One copy of each stays.</p>
              <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[640px]">
                  <thead className="sticky top-0 bg-slate-800 text-left text-slate-300">
                    <tr>
                      <th className={cell}>Date</th><th className={cell}>Trade</th><th className={cell}>Account</th>
                      <th className={`${cell} text-right`}>Net P&amp;L</th><th className={`${cell} text-right`}>Copies to remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {copies.lines.map(([trade, count]) => (
                      <tr key={trade.id} className="border-t border-slate-800">
                        <td className={cell}>{String(trade.date).slice(0, 10)}</td>
                        <td className={cell}>{trade.symbol} {trade.direction} {trade.quantity}</td>
                        <td className={cell}>{trade.broker} {trade.account}{isPaperTrade(trade) ? " (practice)" : ""}</td>
                        <td className={`${cell} text-right tabular-nums`}>{money(Number(trade.profit) || 0)}</td>
                        <td className={`${cell} text-right tabular-nums`}>{count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {wrong.length > 0 && (
            <div>
              <h3 className="font-semibold text-white">
                {wrong.length} trades with the wrong profit, {money(change)} in total
              </h3>
              <p className="mt-1 text-slate-400">
                EdgeLog miscalculated these when part of the position was sold and more was added later.
              </p>
              <div className="mt-3 max-h-80 overflow-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[640px]">
                  <thead className="sticky top-0 bg-slate-800 text-left text-slate-300">
                    <tr>
                      <th className={cell}>Date</th><th className={cell}>Trade</th>
                      <th className={`${cell} text-right`}>Net P&amp;L now</th><th className={`${cell} text-right`}>Correct net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wrong.map(({ trade, net }) => (
                      <tr key={trade.id} className="border-t border-slate-800">
                        <td className={cell}>{String(trade.date).slice(0, 10)}</td>
                        <td className={cell}>{trade.symbol} {trade.direction} {trade.quantity}</td>
                        <td className={`${cell} text-right tabular-nums`}>{money(Number(trade.profit) || 0)}</td>
                        <td className={`${cell} text-right tabular-nums`}>{money(net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {replaced.length > 0 && (
            <div>
              <h3 className="font-semibold text-white">
                {replaced.length} old unfinished {replaced.length === 1 ? "trade" : "trades"} you imported again
              </h3>
              <p className="mt-1 text-slate-400">
                An older import skipped the short sales of that day. The new trades have the same shares, so the old
                record is removed.
              </p>
              <ul className="mt-2 space-y-1">
                {replaced.map(({ trade, by }) => (
                  <li key={trade.id}>
                    {String(trade.date).slice(0, 10)}: {trade.symbol} {trade.direction} {trade.quantity}, showing{" "}
                    {money(Number(trade.profit) || 0)}. Replaced by {by.length} finished trades, {money(total(by))}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {fixable > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void backup()}
                disabled={busy || syncing}
                className="rounded-xl border border-slate-600 px-5 py-3 font-semibold text-white hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                1. Download backup
              </button>
              <button
                type="button"
                onClick={() => void fix()}
                disabled={!backedUp || busy || syncing}
                className="rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                2. Fix these trades
              </button>
            </div>
          )}

          {unfinished.length > 0 && (
            <div>
              <h3 className="font-semibold text-amber-200">{unfinished.length} still marked open</h3>
              <p className="mt-1 text-slate-400">
                The exit is missing, so the profit isn&apos;t final. This tool doesn&apos;t change these.
              </p>
              <ul className="mt-2 space-y-1">
                {unfinished.map((trade) => (
                  <li key={trade.id}>
                    {String(trade.date).slice(0, 10)}: {trade.symbol} {trade.direction} {trade.quantity} at{" "}
                    {Number(trade.entry).toFixed(4)}, showing {money(Number(trade.profit) || 0)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {status && <p role="status" className="text-emerald-300">{status}</p>}
          {error && <p role="alert" className="text-red-300">{error}</p>}
        </div>
      )}
    </section>
  );
}
