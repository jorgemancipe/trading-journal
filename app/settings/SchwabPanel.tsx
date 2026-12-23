"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  autoSchwabOn,
  lastCheckText,
  onAutoSchwabChange,
  setAutoSchwabOn,
  type LastCheck,
} from "../../lib/schwab/autoImport";
import { timeLeftLabel, useSchwabStatus } from "../../lib/schwab/useSchwabStatus";

const RESULT_MESSAGES: Record<string, { text: string; good: boolean }> = {
  connected: { text: "Schwab connected. You can now import trades from Schwab.", good: true },
  cancelled: { text: "Schwab sign-in was cancelled. Nothing was changed.", good: false },
  state_mismatch: {
    text: "That sign-in could not be verified, so it was ignored. Please click Connect Schwab again.",
    good: false,
  },
  not_configured: { text: "Schwab is not set up on the server yet.", good: false },
  not_allowed: { text: "Schwab is not enabled for this EdgeLog account.", good: false },
  error: { text: "Schwab sign-in failed. Please try again in a minute.", good: false },
};

function AutoImportSetting() {
  const on = useSyncExternalStore(onAutoSchwabChange, autoSchwabOn, () => true);
  const text = useSyncExternalStore(onAutoSchwabChange, lastCheckText, () => "");
  let last: LastCheck | null = null;
  try {
    last = text ? (JSON.parse(text) as LastCheck) : null;
  } catch {
    // Not readable: show nothing.
  }

  return (
    <div className="mt-4 border-t border-slate-800 pt-4">
      <label className="flex items-center gap-3 font-semibold text-slate-200">
        <input
          type="checkbox"
          checked={on}
          onChange={(event) => setAutoSchwabOn(event.target.checked)}
          className="h-4 w-4 accent-emerald-500"
        />
        Add new trades automatically
      </label>
      <p className="mt-1 text-slate-400">
        When EdgeLog is open, it adds your finished Schwab trades. Today&apos;s trades are added after 8:00 p.m. New
        York time (5:00 p.m. Pacific). Trades already saved are never changed.
      </p>
      {last && (
        <p className={`mt-2 ${last.ok ? "text-slate-400" : "text-amber-200"}`}>
          Last check {new Date(last.at).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}: {last.text}
        </p>
      )}
    </div>
  );
}

export default function SchwabPanel() {
  const { status, reload } = useSchwabStatus();
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Read ?schwab=... once after returning from Schwab, then clean the URL.
  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("schwab");
    if (!value) return;

    const url = new URL(window.location.href);
    url.searchParams.delete("schwab");
    window.history.replaceState(null, "", url.toString());

    queueMicrotask(() => setResult(value));
  }, []);

  async function handleDisconnect() {
    if (!confirm("Disconnect Schwab from EdgeLog? Your saved trades are not affected.")) return;

    setBusy(true);
    try {
      await fetch("/api/schwab/disconnect", { method: "POST" });
      setResult(null);
      reload();
    } finally {
      setBusy(false);
    }
  }

  const message = result ? RESULT_MESSAGES[result] : null;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Schwab Connection</h2>
      <p className="mt-1 text-sm text-slate-400">
        Import your trades straight from your Schwab account, including Schwab&apos;s exact
        fees. Read-only: EdgeLog can never place orders or move money. You sign in on
        Schwab&apos;s own website; EdgeLog never sees your Schwab password.
      </p>

      {message && (
        <div
          role="status"
          className={`mt-4 rounded-xl border p-3 text-sm ${
            message.good
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
        {!status ? (
          <span className="text-slate-400">Checking Schwab connection...</span>
        ) : !status.configured ? (
          <div className="text-slate-400">
            <div className="font-semibold text-slate-200">Not set up yet</div>
            <p className="mt-1">
              Schwab will appear here once the Schwab app keys are added to the EdgeLog
              server settings.
            </p>
          </div>
        ) : !status.allowed ? (
          <div className="text-slate-400">
            <div className="font-semibold text-slate-200">Not enabled for this account</div>
            <p className="mt-1">The Schwab connection is limited to the account owner.</p>
          </div>
        ) : status.connected ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-emerald-300">Connected</div>
              <p className="mt-1 text-slate-400">
                Schwab asks you to sign in again every 7 days. Time left:{" "}
                <span className="font-semibold text-slate-200">
                  {timeLeftLabel(status.hoursLeft ?? 0)}
                </span>
                .
              </p>
            </div>
            <div className="flex gap-2">
              <a
                href="/api/schwab/connect"
                className="rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-200 hover:border-emerald-500/60"
              >
                Reconnect
              </a>
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                disabled={busy}
                className="rounded-xl border border-red-500/30 px-4 py-2 font-semibold text-red-300 hover:bg-red-500/10 disabled:opacity-60"
              >
                Disconnect
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-200">
                {status.expired ? "Weekly sign-in expired" : "Not connected"}
              </div>
              <p className="mt-1 text-slate-400">
                {status.expired
                  ? "Schwab requires a new sign-in every 7 days."
                  : "Connect once, then use Import from Schwab on the Trades page."}
              </p>
            </div>
            <a
              href="/api/schwab/connect"
              className="rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-400"
            >
              {status.expired ? "Reconnect Schwab" : "Connect Schwab"}
            </a>
          </div>
        )}
        {status?.connected && <AutoImportSetting />}
      </div>

      {status?.setup && !status.connected && (
        <details
          className="mt-4 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm"
          open={status.setup.some((item) => !item.ok)}
        >
          <summary className="cursor-pointer font-semibold text-slate-200">
            Setup check{" "}
            {status.setup.every((item) => item.ok) ? (
              <span className="text-emerald-300">— all settings look right</span>
            ) : (
              <span className="text-amber-300">— something needs fixing</span>
            )}
          </summary>
          <ul className="mt-3 space-y-2">
            {status.setup.map((item) => (
              <li key={item.label} className="flex gap-2">
                <span className={item.ok ? "text-emerald-300" : "text-amber-300"}>
                  {item.ok ? "✓" : "✗"}
                </span>
                <span>
                  <span className="font-semibold text-slate-200">{item.label}:</span>{" "}
                  <span className="break-all text-slate-400">{item.detail}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Compare the App Key&apos;s first and last 4 characters with the Client ID on
            developer.schwab.com, and the Callback URL with the one listed on your Schwab app.
            Secrets are never shown here.
          </p>
        </details>
      )}
    </section>
  );
}
