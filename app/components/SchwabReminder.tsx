"use client";

import { untilText, useScanner } from "../../lib/schwab/scanner";

/** Sidebar notice when the scanner's weekly Schwab sign-in is about to end or has ended. */
export default function SchwabReminder() {
  const { status } = useScanner();
  if (!status?.linked) return null;

  const expired = status.state === "login";
  const soon = status.state === "ok" && (status.hoursLeft ?? 999) <= 48;
  if (!expired && !soon) return null;

  return (
    <div
      role="status"
      className="mx-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200"
    >
      <div className="font-semibold">
        {expired ? "Scanner needs a Schwab sign-in" : `Schwab sign-in ends ${untilText(status.loginUntil)}`}
      </div>
      <p className="mt-1 text-amber-200/80">
        With the market closed: close the scanner, double-click schwab_login_windows.bat, sign in, then start the
        scanner again.
      </p>
    </div>
  );
}
