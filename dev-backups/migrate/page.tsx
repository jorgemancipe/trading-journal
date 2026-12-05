"use client";

import { useMemo, useState } from "react";

import { useTrades } from "../context/TradesContext";
import { createClient } from "../../lib/supabase/client";

type LocalTrade = Record<string, unknown>;

type CloudTrade = {
  id: string;
  source_key: string | null;
  profit: number | string | null;
};

type MigrationRow = {
  user_id: string;
  source_key: string;
  trade_date: string;
  symbol: string;
  side: string | null;
  direction: string | null;
  quantity: number;
  entry: number;
  exit: number;
  profit: number;
  gross_profit: number;
  fees: number;
  commission: number;
  risk: number;
  stop_price: number | null;
  target_price: number | null;
  strategy: string | null;
  broker: string | null;
  account: string | null;
  route: string | null;
  source: string | null;
  notes: string | null;
  screenshot_url: string | null;
  is_open: boolean;
};

export default function MigrationPage() {
  const { trades } = useTrades() as { trades: LocalTrade[] };

  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [cloudTrades, setCloudTrades] = useState<CloudTrade[]>([]);
  const [message, setMessage] = useState(
    "Download and verify the JSON backup before migrating."
  );
  const [loading, setLoading] = useState(false);
  const [migrationComplete, setMigrationComplete] = useState(false);

  function n(value: unknown) {
    const result = Number(value);
    return Number.isFinite(result) ? result : 0;
  }

  function text(value: unknown) {
    const result = String(value ?? "").trim();
    return result || null;
  }

  function normalizeDate(value: unknown) {
    if (!value) return null;

    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return null;

    return date.toISOString();
  }

  function sourceKey(trade: LocalTrade, index: number) {
    return [
      String(trade.broker ?? ""),
      String(trade.account ?? ""),
      String(trade.date ?? ""),
      String(trade.symbol ?? "").toUpperCase(),
      String(trade.side ?? ""),
      String(trade.direction ?? ""),
      n(trade.quantity).toFixed(8),
      n(trade.entry).toFixed(8),
      n(trade.exit).toFixed(8),
      n(trade.profit).toFixed(2),
      `local-index-${index}`,
    ].join("|");
  }

  const localSummary = useMemo(() => {
    const validTrades = trades.filter((trade) => normalizeDate(trade.date));
    const invalidTrades = trades.length - validTrades.length;
    const netPnl = validTrades.reduce(
      (sum, trade) => sum + n(trade.profit),
      0
    );

    return {
      total: trades.length,
      valid: validTrades.length,
      invalid: invalidTrades,
      netPnl,
    };
  }, [trades]);

  const cloudSummary = useMemo(() => {
    const netPnl = cloudTrades.reduce(
      (sum, trade) => sum + n(trade.profit),
      0
    );

    return {
      total: cloudTrades.length,
      netPnl,
    };
  }, [cloudTrades]);

  function downloadBackup() {
    if (!trades.length) {
      setMessage("No local trades are available to back up.");
      return;
    }

    const backup = {
      exportedAt: new Date().toISOString(),
      application: "EdgeLog",
      storage: "localStorage",
      tradeCount: trades.length,
      netPnl: localSummary.netPnl,
      trades,
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: "application/json;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const date = new Date().toISOString().slice(0, 10);

    link.href = url;
    link.download = `edgelog-local-trades-backup-${date}.json`;
    link.click();
    URL.revokeObjectURL(url);

    setBackupDownloaded(true);
    setMessage(
      `Backup downloaded. Verify the file contains ${trades.length} trades before migrating.`
    );
  }

  async function getAuthenticatedUser() {
    const supabase = createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      throw new Error(error?.message || "No authenticated user was found.");
    }

    return { supabase, user };
  }

  async function refreshCloudSummary() {
    setLoading(true);
    setMessage("Reading cloud trades...");

    try {
      const { supabase } = await getAuthenticatedUser();
      const { data, error } = await supabase
        .from("trades")
        .select("id, source_key, profit")
        .order("trade_date", { ascending: false });

      if (error) throw error;

      setCloudTrades((data || []) as CloudTrade[]);
      setMessage(`Cloud summary refreshed: ${data?.length || 0} trades found.`);
    } catch (error) {
      setMessage(
        `Cloud read failed: ${error instanceof Error ? error.message : "Unknown error"}`
      );
    } finally {
      setLoading(false);
    }
  }

  function buildMigrationRows(userId: string) {
    const rows: MigrationRow[] = [];
    const invalidIndexes: number[] = [];

    trades.forEach((trade, index) => {
      const tradeDate = normalizeDate(trade.date);

      if (!tradeDate) {
        invalidIndexes.push(index + 1);
        return;
      }

      rows.push({
        user_id: userId,
        source_key: sourceKey(trade, index),
        trade_date: tradeDate,
        symbol: String(trade.symbol || "UNKNOWN").toUpperCase(),
        side: text(trade.side),
        direction: text(trade.direction),
        quantity: n(trade.quantity),
        entry: n(trade.entry),
        exit: n(trade.exit),
        profit: n(trade.profit),
        gross_profit: n(trade.grossProfit ?? trade.profit),
        fees: n(trade.fees),
        commission: n(trade.commission),
        risk: n(trade.risk),
        stop_price: trade.stop == null ? null : n(trade.stop),
        target_price: trade.target == null ? null : n(trade.target),
        strategy: text(trade.strategy),
        broker: text(trade.broker),
        account: text(trade.account),
        route: text(trade.route),
        source: text(trade.source) || "LOCALSTORAGE_MIGRATION",
        notes: text(trade.notes),
        screenshot_url: text(trade.screenshotUrl),
        is_open: Boolean(trade.open),
      });
    });

    return { rows, invalidIndexes };
  }

  function formatSupabaseError(prefix: string, error: unknown) {
    console.error(prefix, error);

    if (error && typeof error === "object") {
      const item = error as {
        code?: string;
        message?: string;
        details?: string;
        hint?: string;
      };

      const parts = [
        item.code ? `Code: ${item.code}` : "",
        item.message ? `Message: ${item.message}` : "",
        item.details ? `Details: ${item.details}` : "",
        item.hint ? `Hint: ${item.hint}` : "",
      ].filter(Boolean);

      return parts.length
        ? `${prefix}: ${parts.join(" | ")}`
        : `${prefix}: ${JSON.stringify(error)}`;
    }

    return `${prefix}: ${String(error)}`;
  }

  async function clearIncompleteCloudMigration() {
    if (!cloudTrades.length) {
      setMessage("No cloud trades are available to remove.");
      return;
    }

    if (!confirm(`Delete ${cloudTrades.length} incomplete cloud trade(s)? Local trades and the JSON backup will not be changed.`)) {
      return;
    }

    setLoading(true);
    setMessage("Removing incomplete cloud migration...");

    try {
      const { supabase } = await getAuthenticatedUser();
      const ids = cloudTrades.map((trade) => trade.id);
      const { error } = await supabase.from("trades").delete().in("id", ids);
      if (error) throw error;

      const { data, error: verifyError } = await supabase
        .from("trades")
        .select("id, source_key, profit")
        .order("trade_date", { ascending: false });
      if (verifyError) throw verifyError;

      setCloudTrades((data || []) as CloudTrade[]);
      setMigrationComplete(false);
      setMessage(`Incomplete cloud migration removed. ${data?.length || 0} cloud trade(s) remain. Local storage was not changed.`);
    } catch (error) {
      setMessage(formatSupabaseError("Cleanup failed", error));
    } finally {
      setLoading(false);
    }
  }

  async function migrateTrades() {
    if (!backupDownloaded) {
      setMessage("Download and verify the JSON backup before migrating.");
      return;
    }

    if (!trades.length) {
      setMessage("No local trades are available to migrate.");
      return;
    }

    if (
      !confirm(
        `Migrate ${trades.length} local trades to Supabase? Local trades will not be deleted.`
      )
    ) {
      return;
    }

    setLoading(true);
    setMigrationComplete(false);
    setMessage("Preparing migration...");

    try {
      const { supabase, user } = await getAuthenticatedUser();
      const { rows, invalidIndexes } = buildMigrationRows(user.id);

      if (invalidIndexes.length) {
        throw new Error(
          `${invalidIndexes.length} trade(s) have invalid dates. Migration stopped without uploading anything.`
        );
      }

      const { error } = await supabase.from("trades").upsert(rows, {
        onConflict: "user_id,source_key",
        ignoreDuplicates: true,
      });

      if (error) throw error;

      const { data: verifiedRows, error: verifyError } = await supabase
        .from("trades")
        .select("id, source_key, profit")
        .order("trade_date", { ascending: false });

      if (verifyError) throw verifyError;

      const verified = (verifiedRows || []) as CloudTrade[];
      setCloudTrades(verified);
      setMigrationComplete(true);
      setMessage(
        `Migration finished. Supabase now contains ${verified.length} trade(s). Local storage was not changed.`
      );
    } catch (error) {
      setMessage(formatSupabaseError("Migration failed", error));
    } finally {
      setLoading(false);
    }
  }

  const countsMatch =
    localSummary.valid > 0 && cloudSummary.total === localSummary.valid;

  const pnlMatches =
    Math.abs(cloudSummary.netPnl - localSummary.netPnl) < 0.01;

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-white">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Local-to-Cloud Migration</h1>
          <p className="mt-2 text-slate-400">
            Back up local EdgeLog trades, migrate them to Supabase, and verify
            the result without deleting localStorage.
          </p>
        </div>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <SummaryCard label="Local Trades" value={String(localSummary.total)} />
          <SummaryCard
            label="Valid for Migration"
            value={String(localSummary.valid)}
            color="text-emerald-400"
          />
          <SummaryCard
            label="Cloud Trades"
            value={String(cloudSummary.total)}
            color="text-sky-400"
          />
          <SummaryCard
            label="Local Net P&L"
            value={localSummary.netPnl.toFixed(2)}
            color={
              localSummary.netPnl >= 0 ? "text-emerald-400" : "text-red-400"
            }
          />
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Step 1: Create a Local Backup</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Download the JSON file and confirm the filename appears in your
            Downloads folder before using the migration button.
          </p>

          <button
            type="button"
            onClick={downloadBackup}
            className="mt-5 rounded-xl bg-emerald-400 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-300"
          >
            Download JSON Backup
          </button>

          {backupDownloaded && (
            <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
              Backup download initiated. Verify the downloaded file before
              continuing.
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Step 2: Check Supabase</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Read your authenticated cloud rows before migration. RLS limits the
            result to the signed-in user.
          </p>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={refreshCloudSummary}
              disabled={loading}
              className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-5 py-3 font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
            >
              Refresh Cloud Count
            </button>

            <button
              type="button"
              onClick={clearIncompleteCloudMigration}
              disabled={loading || cloudTrades.length === 0 || countsMatch}
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-5 py-3 font-semibold text-red-300 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Remove Incomplete Cloud Migration
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Step 3: Migrate</h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Migration uses a deterministic source key that includes each local trade
            position. This preserves legitimate trades that otherwise have identical
            values while still allowing a safe repeat of the same migration order.
          </p>

          <button
            type="button"
            onClick={migrateTrades}
            disabled={loading || !backupDownloaded || localSummary.total === 0}
            className="mt-5 rounded-xl bg-purple-500 px-5 py-3 font-semibold text-white hover:bg-purple-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? "Working..." : "Migrate Local Trades to Supabase"}
          </button>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="text-xl font-semibold">Validation</h2>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            <ValidationCard
              label="Trade Counts"
              value={
                countsMatch
                  ? "Match"
                  : `${localSummary.valid} local / ${cloudSummary.total} cloud`
              }
              success={countsMatch}
            />

            <ValidationCard
              label="Net P&L"
              value={
                pnlMatches
                  ? "Match"
                  : `${localSummary.netPnl.toFixed(2)} local / ${cloudSummary.netPnl.toFixed(2)} cloud`
              }
              success={pnlMatches}
            />
          </div>

          {migrationComplete && countsMatch && pnlMatches && (
            <div className="mt-5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
              Migration validated successfully. Keep the JSON backup and local
              trades until EdgeLog is switched to cloud storage in the next
              phase.
            </div>
          )}
        </section>

        <section
          className={[
            "rounded-2xl border p-5 text-sm",
            message.toLowerCase().includes("failed") ||
            message.toLowerCase().includes("invalid")
              ? "border-red-500/30 bg-red-500/10 text-red-300"
              : "border-amber-500/20 bg-amber-500/5 text-amber-200",
          ].join(" ")}
        >
          {message}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <h2 className="font-semibold text-white">Safety Guarantees</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-400">
            <li>• This page does not delete or clear localStorage trades.</li>
            <li>• Invalid trade dates stop the migration before upload.</li>
            <li>• Supabase RLS associates rows with the authenticated user.</li>
            <li>• Each source key includes the local trade position to preserve identical-looking trades.</li>
          </ul>
        </section>
      </div>
    </main>
  );
}

function SummaryCard({
  label,
  value,
  color = "text-white",
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="text-xs uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className={`mt-2 text-2xl font-bold ${color}`}>{value}</div>
    </div>
  );
}

function ValidationCard({
  label,
  value,
  success,
}: {
  label: string;
  value: string;
  success: boolean;
}) {
  return (
    <div
      className={[
        "rounded-xl border p-4",
        success
          ? "border-emerald-500/30 bg-emerald-500/10"
          : "border-slate-700 bg-slate-950",
      ].join(" ")}
    >
      <div className="text-xs uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div
        className={[
          "mt-2 font-semibold",
          success ? "text-emerald-300" : "text-slate-300",
        ].join(" ")}
      >
        {value}
      </div>
    </div>
  );
}
