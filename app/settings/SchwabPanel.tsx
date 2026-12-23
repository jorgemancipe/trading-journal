"use client";

import { useState, useSyncExternalStore } from "react";

import {
  autoSchwabOn,
  lastCheckText,
  onAutoSchwabChange,
  setAutoSchwabOn,
  type LastCheck,
} from "../../lib/schwab/autoImport";
import { linkScanner, unlinkScanner, untilText, useScanner } from "../../lib/schwab/scanner";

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
        While EdgeLog and the scanner are open, EdgeLog adds your finished Schwab trades. Today&apos;s trades are added after 8:00 p.m. New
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

const HELP = {
  offline:
    "Start the scanner on this computer and try again. If your browser asks whether EdgeLog may reach apps on this device, choose Allow.",
  old: "Install the scanner update for EdgeLog, start the scanner again, and try once more.",
  login:
    "With the market closed: close the scanner, double-click schwab_login_windows.bat, sign in, then start the scanner again.",
  other: "",
  ok: "",
};

export default function SchwabPanel() {
  const { status, reload } = useScanner();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function connect() {
    setBusy(true);
    setProblem("");
    try {
      const result = await linkScanner();
      if (result.state !== "ok") setProblem(`${result.message} ${HELP[result.state]}`.trim());
    } finally {
      setBusy(false);
    }
  }

  const button =
    "rounded-xl border border-slate-700 px-4 py-2 font-semibold text-slate-200 hover:border-emerald-500/60 disabled:opacity-60";

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
      <h2 className="text-xl font-semibold">Schwab trades</h2>
      <p className="mt-1 text-sm text-slate-400">
        Your Gap &amp; Go scanner keeps the only Schwab sign-in, and EdgeLog reads your trades through it, with
        Schwab&apos;s exact fees. Read-only: EdgeLog can never place orders or move money.
      </p>

      <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
        {!status ? (
          <span className="text-slate-400">Checking the scanner...</span>
        ) : !status.linked ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-200">Not connected in this browser</div>
              <p className="mt-1 text-slate-400">Works on the computer that runs your scanner. Start the scanner first.</p>
            </div>
            <button
              type="button"
              onClick={() => void connect()}
              disabled={busy}
              className="rounded-xl bg-emerald-500 px-5 py-3 font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {busy ? "Connecting..." : "Connect to scanner"}
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className={`font-semibold ${status.state === "ok" ? "text-emerald-300" : "text-amber-200"}`}>
                  {status.state === "ok" ? "Connected to your scanner" : status.message}
                </div>
                <p className="mt-1 text-slate-400">
                  {status.state === "ok" ? (
                    <>
                      The scanner&apos;s Schwab sign-in lasts until{" "}
                      <span className="font-semibold text-slate-200">{untilText(status.loginUntil)}</span>.
                    </>
                  ) : (
                    HELP[status.state]
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={reload} className={button}>
                  Check again
                </button>
                <button type="button" onClick={unlinkScanner} className={button}>
                  Turn off
                </button>
              </div>
            </div>
            <AutoImportSetting />
          </>
        )}
        {problem && (
          <p role="alert" className="mt-3 text-amber-200">
            {problem}
          </p>
        )}
      </div>
    </section>
  );
}
