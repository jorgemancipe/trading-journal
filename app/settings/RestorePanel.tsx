"use client";

import { useRef, useState } from "react";
import { createClient } from "../../lib/supabase/client";

/**
 * Restore from an EdgeLog backup file (made by "Download Full Backup").
 *
 * Safety rules:
 * - ADD ONLY. Restore inserts rows that are missing from the account.
 *   It never updates or deletes anything that already exists.
 * - Preview first. Nothing is written until the user confirms.
 * - Only known columns are copied, and every row is saved under the
 *   signed-in user's id (Row Level Security enforces this too).
 */

type Row = Record<string, unknown>;

type BackupFile = {
  app: "EdgeLog";
  backupVersion: number;
  exportedAt?: string;
  account?: { email?: string | null; userId?: string | null };
  tables: {
    trades: Row[];
    journal_entries: Row[];
    playbooks: Row[];
    user_settings: Row[];
  };
};

// Columns copied for each table. Anything else in the file is ignored.
const TRADE_COLUMNS = [
  "source_key",
  "trade_date",
  "symbol",
  "side",
  "direction",
  "quantity",
  "entry",
  "exit",
  "profit",
  "gross_profit",
  "fees",
  "commission",
  "risk",
  "stop_price",
  "target_price",
  "strategy",
  "broker",
  "account",
  "route",
  "source",
  "notes",
  "screenshot_url",
  "is_open",
  "exit_date",
] as const;

const JOURNAL_COLUMNS = [
  "journal_date",
  "session_notes",
  "trading_focus",
  "mistakes",
  "lessons",
] as const;

const PLAYBOOK_COLUMNS = ["name", "description", "rules"] as const;

const SETTINGS_COLUMNS = [
  "starting_balance",
  "profit_target",
  "max_drawdown",
  "daily_loss_limit",
  "risk_per_trade",
] as const;

const PAGE_SIZE = 1000;
const INSERT_CHUNK = 500;

type Plan = {
  userId: string;
  fileName: string;
  exportedAt: string | null;
  backupEmail: string | null;
  differentAccount: boolean;
  trades: Row[];
  journal: Row[];
  playbooks: Row[];
  settings: Row[];
  skipped: {
    trades: number;
    journal: number;
    playbooks: number;
    settings: number;
  };
};

function pick(row: Row, columns: readonly string[], userId: string): Row {
  const result: Row = { user_id: userId };
  for (const column of columns) {
    if (column in row) {
      result[column] = row[column];
    }
  }
  return result;
}

function num(value: unknown) {
  const result = Number(value);
  return Number.isFinite(result) ? result.toFixed(4) : "";
}

function tradeFingerprint(row: Row) {
  return [
    String(row.trade_date ?? "").slice(0, 19),
    String(row.symbol ?? "").trim().toUpperCase(),
    num(row.quantity),
    num(row.entry),
    num(row.exit),
    num(row.profit),
  ].join("|");
}

function isRowArray(value: unknown): value is Row[] {
  return (
    Array.isArray(value) &&
    value.every((item) => item !== null && typeof item === "object")
  );
}

function parseBackup(text: string): BackupFile {
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not a valid EdgeLog backup (not JSON).");
  }

  const file = data as Partial<BackupFile> | null;

  if (!file || file.app !== "EdgeLog" || !file.tables) {
    throw new Error(
      "This file is not an EdgeLog backup. Choose a file made with Download Full Backup."
    );
  }

  if (file.backupVersion !== 1) {
    throw new Error(
      `Unsupported backup version (${String(file.backupVersion)}).`
    );
  }

  const tables = file.tables;

  for (const name of [
    "trades",
    "journal_entries",
    "playbooks",
    "user_settings",
  ] as const) {
    if (!isRowArray(tables[name])) {
      throw new Error(`The backup file is damaged: "${name}" is missing.`);
    }
  }

  return file as BackupFile;
}

async function fetchAll(
  supabase: ReturnType<typeof createClient>,
  table: string,
  columns: string,
  userId: string
): Promise<Row[]> {
  const rows: Row[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .eq("user_id", userId)
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      throw new Error(`${table}: ${error.message}`);
    }

    rows.push(...((data ?? []) as unknown as Row[]));

    if (!data || data.length < PAGE_SIZE) {
      return rows;
    }
  }
}

async function insertInChunks(
  supabase: ReturnType<typeof createClient>,
  table: string,
  rows: Row[],
  onProgress: (done: number) => void
) {
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    const chunk = rows.slice(start, start + INSERT_CHUNK);
    let { error } = await supabase.from(table).insert(chunk);

    // Database without the optional exit_date column: save without it.
    if (error?.message?.includes("exit_date")) {
      ({ error } = await supabase.from(table).insert(
        chunk.map((row) => {
          const copy = { ...row };
          delete copy.exit_date;
          return copy;
        })
      ));
    }

    if (error) {
      throw new Error(`${table}: ${error.message}`);
    }

    onProgress(Math.min(start + chunk.length, rows.length));
  }
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export default function RestorePanel() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [confirmedOtherAccount, setConfirmedOtherAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  function reset() {
    setPlan(null);
    setConfirmedOtherAccount(false);
    setStatus("");
    setError("");
    setDone(false);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  async function handleFile(file: File) {
    setBusy(true);
    setPlan(null);
    setConfirmedOtherAccount(false);
    setError("");
    setDone(false);
    setStatus("Checking backup file...");

    try {
      const backup = parseBackup(await file.text());

      const supabase = createClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error("Please sign in again before restoring.");
      }

      setStatus("Comparing with your account...");

      const [existingTrades, existingJournal, existingPlaybooks, existingSettings] =
        await Promise.all([
          fetchAll(
            supabase,
            "trades",
            "source_key, trade_date, symbol, quantity, entry, exit, profit",
            user.id
          ),
          fetchAll(supabase, "journal_entries", "journal_date", user.id),
          fetchAll(supabase, "playbooks", "name", user.id),
          fetchAll(supabase, "user_settings", "user_id", user.id),
        ]);

      // Trades: skip anything that already exists (same import key, or
      // same date/symbol/quantity/entry/exit/P&L), and duplicates in the file.
      const keys = new Set(
        existingTrades.map((row) => row.source_key).filter(Boolean)
      );
      const prints = new Set(existingTrades.map(tradeFingerprint));
      const trades: Row[] = [];

      for (const row of backup.tables.trades) {
        const key = row.source_key;
        const print = tradeFingerprint(row);

        if ((key && keys.has(key)) || prints.has(print)) {
          continue;
        }

        if (key) keys.add(key);
        prints.add(print);
        trades.push(pick(row, TRADE_COLUMNS, user.id));
      }

      // Journal: one entry per date. Existing dates are kept as they are.
      const journalDates = new Set(
        existingJournal.map((row) => String(row.journal_date))
      );
      const journal: Row[] = [];

      for (const row of backup.tables.journal_entries) {
        const date = String(row.journal_date ?? "");
        if (!date || journalDates.has(date)) continue;
        journalDates.add(date);
        journal.push(pick(row, JOURNAL_COLUMNS, user.id));
      }

      // Playbooks: one per name. Existing names are kept as they are.
      const playbookNames = new Set(
        existingPlaybooks.map((row) =>
          String(row.name ?? "").trim().toLowerCase()
        )
      );
      const playbooks: Row[] = [];

      for (const row of backup.tables.playbooks) {
        const name = String(row.name ?? "").trim();
        if (!name || playbookNames.has(name.toLowerCase())) continue;
        playbookNames.add(name.toLowerCase());
        playbooks.push(pick(row, PLAYBOOK_COLUMNS, user.id));
      }

      // Settings: only restored when the account has none.
      const settings =
        existingSettings.length === 0 && backup.tables.user_settings.length > 0
          ? [pick(backup.tables.user_settings[0], SETTINGS_COLUMNS, user.id)]
          : [];

      const backupUserId = backup.account?.userId ?? null;

      setPlan({
        userId: user.id,
        fileName: file.name,
        exportedAt: backup.exportedAt ?? null,
        backupEmail: backup.account?.email ?? null,
        differentAccount: Boolean(backupUserId && backupUserId !== user.id),
        trades,
        journal,
        playbooks,
        settings,
        skipped: {
          trades: backup.tables.trades.length - trades.length,
          journal: backup.tables.journal_entries.length - journal.length,
          playbooks: backup.tables.playbooks.length - playbooks.length,
          settings: backup.tables.user_settings.length - settings.length,
        },
      });
      setStatus("");
    } catch (restoreError) {
      setStatus("");
      setError(
        restoreError instanceof Error
          ? restoreError.message
          : "Unable to read the backup file."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore() {
    if (!plan) return;

    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user || user.id !== plan.userId) {
        throw new Error(
          "Your sign-in changed. Choose the backup file again."
        );
      }

      const steps: [string, string, Row[]][] = [
        ["trades", "trades", plan.trades],
        ["journal_entries", "journal entries", plan.journal],
        ["playbooks", "playbooks", plan.playbooks],
        ["user_settings", "settings", plan.settings],
      ];

      for (const [table, label, rows] of steps) {
        if (rows.length === 0) continue;
        await insertInChunks(supabase, table, rows, (count) =>
          setStatus(`Restoring ${label}: ${count} of ${rows.length}...`)
        );
      }

      setDone(true);
      setStatus("Restore complete. Reloading EdgeLog...");
      setTimeout(() => window.location.reload(), 1500);
    } catch (restoreError) {
      setStatus("");
      setError(
        `${
          restoreError instanceof Error
            ? restoreError.message
            : "Restore failed."
        } Anything restored before the error was kept; choosing the file again will add only what is still missing.`
      );
    } finally {
      setBusy(false);
    }
  }

  const total = plan
    ? plan.trades.length +
      plan.journal.length +
      plan.playbooks.length +
      plan.settings.length
    : 0;

  const canRestore =
    plan !== null &&
    total > 0 &&
    !busy &&
    !done &&
    (!plan.differentAccount || confirmedOtherAccount);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Restore from Backup</h2>
      <p className="mt-1 text-sm text-slate-400">
        Load an EdgeLog backup file to bring back anything that is missing.
        Restore only adds missing items. It never changes or deletes what is
        already in your account.
      </p>

      <div className="mt-5">
        <label className="inline-flex cursor-pointer items-center rounded-xl border border-slate-700 bg-slate-950 px-5 py-3 font-semibold text-slate-200 transition hover:border-emerald-500/60">
          Choose Backup File
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleFile(file);
            }}
          />
        </label>
      </div>

      {plan && (
        <div className="mt-5 rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm">
          <div className="font-semibold text-slate-100">{plan.fileName}</div>
          <div className="mt-1 text-slate-400">
            Backup made{" "}
            {plan.exportedAt
              ? new Date(plan.exportedAt).toLocaleString()
              : "on an unknown date"}
            {plan.backupEmail ? ` from ${plan.backupEmail}` : ""}.
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PlanRow
              label="Trades"
              add={plan.trades.length}
              skip={plan.skipped.trades}
            />
            <PlanRow
              label="Journal entries"
              add={plan.journal.length}
              skip={plan.skipped.journal}
            />
            <PlanRow
              label="Playbooks"
              add={plan.playbooks.length}
              skip={plan.skipped.playbooks}
            />
            <PlanRow
              label="Settings"
              add={plan.settings.length}
              skip={plan.skipped.settings}
            />
          </div>

          {plan.differentAccount && (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
              <div className="font-semibold">
                This backup is from a different account
                {plan.backupEmail ? ` (${plan.backupEmail})` : ""}.
              </div>
              <p className="mt-1 text-amber-200/80">
                Restoring will copy its data into the account you are signed
                in to now.
              </p>
              <label className="mt-2 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={confirmedOtherAccount}
                  onChange={(event) =>
                    setConfirmedOtherAccount(event.target.checked)
                  }
                />
                I understand. Copy it into my current account.
              </label>
            </div>
          )}

          {total === 0 ? (
            <div className="mt-4 text-emerald-300">
              Nothing to restore. Everything in this backup is already in your
              account.
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleRestore}
                disabled={!canRestore}
                className="rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy
                  ? "Restoring..."
                  : `Restore ${plural(total, "item", "items")}`}
              </button>
              <button
                type="button"
                onClick={reset}
                disabled={busy}
                className="rounded-xl border border-slate-700 px-5 py-3 font-semibold text-slate-300 transition hover:border-slate-500 disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}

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
          {error}
        </div>
      )}
    </section>
  );
}

function PlanRow({
  label,
  add,
  skip,
}: {
  label: string;
  add: number;
  skip: number;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
      <div className="text-slate-400">{label}</div>
      <div className="mt-1">
        <span className="font-semibold text-emerald-300">{add} to add</span>
        <span className="text-slate-500">
          {" "}
          · {skip} skipped (already there)
        </span>
      </div>
    </div>
  );
}
