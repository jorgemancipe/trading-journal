"use client";

import { timeLeftLabel, useSchwabStatus } from "../../lib/schwab/useSchwabStatus";

/** Sidebar notice when the weekly Schwab sign-in is about to expire or has expired. */
export default function SchwabReminder() {
  const { status } = useSchwabStatus();

  if (!status || !status.configured || !status.allowed) return null;

  const expired = Boolean(status.expired);
  const soon = status.connected && (status.hoursLeft ?? 999) <= 24;

  if (!expired && !soon) return null;

  return (
    <div
      role="status"
      className="mx-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200"
    >
      <div className="font-semibold">
        {expired
          ? "Schwab sign-in expired"
          : `Schwab sign-in expires in ${timeLeftLabel(status.hoursLeft ?? 0)}`}
      </div>
      <p className="mt-1 text-amber-200/80">Schwab asks you to sign in again every 7 days.</p>
      <a
        href="/api/schwab/connect"
        className="mt-2 inline-block rounded-lg bg-amber-400 px-3 py-1.5 font-semibold text-slate-950 hover:bg-amber-300"
      >
        Reconnect Schwab
      </a>
    </div>
  );
}
