"use client";

import { useState } from "react";
import { createClient } from "../../lib/supabase/client";

/**
 * Full account backup.
 *
 * Reads every row the signed-in user owns from the four EdgeLog tables and
 * downloads them as a single JSON file. Read-only: nothing is changed in
 * Supabase. Row Level Security already limits each query to the user's own
 * rows; the explicit user_id filter is an extra safeguard.
 */

const TABLES = [
  { name: "trades", order: "trade_date" },
  { name: "journal_entries", order: "journal_date" },
  { name: "playbooks", order: "name" },
  { name: "user_settings", order: null },
] as const;

type TableName = (typeof TABLES)[number]["name"];

// Supabase returns at most 1,000 rows per request, so read in pages.
const PAGE_SIZE = 1000;

type Row = Record<string, unknown>;

async function fetchAllRows(
  supabase: ReturnType<typeof createClient>,
  table: TableName,
  order: string | null,
  userId: string
): Promise<Row[]> {
  const rows: Row[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from(table)
      .select("*")
      .eq("user_id", userId)
      .range(from, from + PAGE_SIZE - 1);

    if (order) {
      query = query.order(order, { ascending: true });
    }

    const { data, error } = await query;

    if (error) {
      throw new Error(`${table}: ${error.message}`);
    }

    rows.push(...((data ?? []) as Row[]));

    if (!data || data.length < PAGE_SIZE) {
      return rows;
    }
  }
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function localDateStamp(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}`;
}

function downloadJson(fileName: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads everything, downloads the file, and returns how many rows it holds. */
export async function downloadFullBackup(
  onStatus: (message: string) => void
): Promise<Record<TableName, number>> {
  const supabase = createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new Error("Please sign in again before downloading a backup.");
  }

  const tables = {} as Record<TableName, Row[]>;

  for (const table of TABLES) {
    onStatus(`Reading ${table.name.replace("_", " ")}...`);
    tables[table.name] = await fetchAllRows(
      supabase,
      table.name,
      table.order,
      user.id
    );
  }

  const now = new Date();
  const counts = Object.fromEntries(
    TABLES.map((table) => [table.name, tables[table.name].length])
  ) as Record<TableName, number>;

  downloadJson(`edgelog-backup-${localDateStamp(now)}.json`, {
    app: "EdgeLog",
    backupVersion: 1,
    exportedAt: now.toISOString(),
    account: { email: user.email ?? null, userId: user.id },
    counts,
    tables,
  });

  return counts;
}

export default function BackupPanel() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  async function handleBackup() {
    setBusy(true);
    setError("");
    setStatus("Preparing backup...");

    try {
      const counts = await downloadFullBackup(setStatus);

      setStatus(
        `Backup downloaded: ${plural(counts.trades, "trade", "trades")}, ${plural(
          counts.journal_entries,
          "journal entry",
          "journal entries"
        )}, ${plural(counts.playbooks, "playbook", "playbooks")}, ${plural(
          counts.user_settings,
          "settings record",
          "settings records"
        )}.`
      );
    } catch (backupError) {
      setStatus("");
      setError(
        backupError instanceof Error
          ? backupError.message
          : "Unable to create the backup."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Backup</h2>
      <p className="mt-1 text-sm text-slate-400">
        Download everything in your EdgeLog account as one file: trades,
        journal entries, playbooks and settings. Nothing in your account is
        changed.
      </p>

      <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={handleBackup}
          disabled={busy}
          className="rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Preparing..." : "Download Full Backup"}
        </button>
        <p className="text-sm text-slate-500">
          Tip: download one each week and keep it somewhere safe, such as
          Google Drive.
        </p>
      </div>

      {status && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-300"
        >
          {status}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300"
        >
          Backup failed: {error}
        </div>
      )}
    </section>
  );
}
