"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  autoImportRange,
  autoSchwabOn,
  lastCheck,
  planAutoImport,
  saveLastCheck,
  type SchwabItem,
} from "../../lib/schwab/autoImport";
import { useSchwabStatus } from "../../lib/schwab/useSchwabStatus";
import type { BuiltTrade } from "../../lib/tradeBuilder";
import { useTrades } from "../context/TradesContext";

/** Look again after this long (also when EdgeLog stays open all day). */
const EVERY_MS = 30 * 60_000;

const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
const trades = (count: number) => `${count} ${count === 1 ? "trade" : "trades"}`;

/** "2 trades on 12/21, 5 trades on 12/22" */
function byDay(list: BuiltTrade[]): string {
  const days = new Map<string, number>();
  for (const trade of list) {
    const key = String(trade.exitDate || trade.date).slice(5, 10).replace("-", "/");
    days.set(key, (days.get(key) || 0) + 1);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([key, count]) => `${trades(count)} on ${key}`).join(", ");
}

/** Adds finished Schwab trades when EdgeLog is opened. Never changes saved trades. */
export default function AutoSchwabImport() {
  const { allTrades, addTrades, readSavedTrades, storageLoaded, syncing, syncError } = useTrades();
  const { status } = useSchwabStatus();
  const [notice, setNotice] = useState<{ good: boolean; text: string } | null>(null);
  const running = useRef(false);

  const ready = Boolean(status?.connected && status.allowed && storageLoaded && !syncing && !syncError);

  const check = useCallback(async () => {
    if (running.current || !autoSchwabOn()) return;
    const last = lastCheck();
    if (last && Date.now() - new Date(last.at).getTime() < EVERY_MS) return;

    running.current = true;
    const finish = (ok: boolean, text: string) => saveLastCheck({ at: new Date().toISOString(), ok, text });

    try {
      const { from, to, addSince } = autoImportRange(allTrades);
      const response = await fetch("/api/schwab/executions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, to }),
      });
      const data = (await response.json().catch(() => ({}))) as { executions?: SchwabItem[]; error?: string };
      if (!response.ok || !data.executions) throw new Error(data.error || "Could not read trades from Schwab.");

      let plan = planAutoImport(data.executions, allTrades, addSince);
      if (plan.add.length) {
        // Decide with what is saved right now: another browser may have added trades.
        const saved = await readSavedTrades();
        if (!saved) throw new Error("Your saved trades could not be checked.");
        plan = planAutoImport(data.executions, saved, addSince);
      }
      let added = 0;

      if (plan.add.length) {
        const result = await addTrades(plan.add);
        if (!result.success) throw new Error(result.error || "The new trades could not be saved.");
        added = result.added;
      }

      if (added) {
        const profit = plan.add.reduce((sum, trade) => sum + trade.profit, 0);
        setNotice({
          good: true,
          text:
            added === plan.add.length
              ? `Added from Schwab: ${byDay(plan.add)}. Net P&L ${money(profit)}.`
              : `Added ${trades(added)} from Schwab.`,
        });
      } else if (plan.unclear.length) {
        setNotice({
          good: false,
          text: `Not added: ${byDay(plan.unclear)} from Schwab overlap trades you already have. Check them in Trades > Trade Import Tools.`,
        });
      }

      finish(
        true,
        [
          added ? `added ${trades(added)}` : "nothing new",
          plan.savedFromDas.length ? `${trades(plan.savedFromDas.length)} skipped (already saved from DAS)` : "",
          plan.unclear.length ? `${trades(plan.unclear.length)} not added because they overlap saved trades` : "",
        ]
          .filter(Boolean)
          .join(", ")
      );
    } catch (error) {
      const text = error instanceof Error ? error.message : "Unknown error.";
      setNotice({ good: false, text: `Schwab trades were not updated. ${text}` });
      finish(false, text);
    } finally {
      running.current = false;
    }
  }, [allTrades, addTrades, readSavedTrades]);

  useEffect(() => {
    if (!ready) return;

    // One tab at a time, so two open tabs can't add the same trades.
    const run = () => {
      if (document.visibilityState !== "visible") return;
      if (navigator.locks) {
        void navigator.locks.request("edgelog-auto-schwab", { ifAvailable: true }, async (lock) => {
          if (lock) await check();
        });
      } else {
        void check();
      }
    };

    const first = setTimeout(run, 0);
    const timer = setInterval(run, 60_000);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("edgelog:auto-schwab", run);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("edgelog:auto-schwab", run);
    };
  }, [ready, check]);

  if (!notice) return null;

  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-4 border-b px-6 py-3 text-sm ${
        notice.good
          ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-200"
          : "border-amber-500/30 bg-amber-500/10 text-amber-200"
      }`}
    >
      <p>{notice.text}</p>
      <button type="button" onClick={() => setNotice(null)} className="shrink-0 font-semibold hover:text-white">
        Close
      </button>
    </div>
  );
}
