"use client";

import { useCallback, useEffect, useState } from "react";

import { createClient } from "../supabase/client";
import type { SchwabItem } from "./autoImport";
import { shiftDate } from "../tradeBuilder";
import { transactionToExecutions, type Transaction } from "./transactions";

/**
 * Schwab trades come through the Gap & Go scanner on this computer, which
 * keeps the only Schwab sign-in. EdgeLog has none of its own: two sign-ins to
 * the same Schwab app cancel each other.
 */

const SCANNER = "http://localhost:8765/api/edgelog";
const LINK_KEY = "edgelog.scanner.user";
const CHANGED = "edgelog:scanner";

export class ScannerError extends Error {
  constructor(
    message: string,
    readonly kind: "offline" | "old" | "login" | "other"
  ) {
    super(message);
  }
}

async function ask<T>(path: string, timeout: number): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${SCANNER}${path}`, {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(timeout),
      // Tells Chrome this goes to a program on this computer, so it asks permission.
      targetAddressSpace: "loopback",
    } as RequestInit);
  } catch {
    throw new ScannerError("EdgeLog could not reach the scanner on this computer.", "offline");
  }

  const data = (await response.json().catch(() => ({}))) as T & { error?: string; needs_login?: boolean };
  if (response.ok) return data;
  if (data.needs_login) throw new ScannerError("The scanner needs a new Schwab sign-in.", "login");
  if (response.status === 404) throw new ScannerError("The scanner needs its update for EdgeLog.", "old");
  throw new ScannerError(data.error || `The scanner answered with an error (${response.status}).`, "other");
}

/** Schwab limits how much one request may cover, so long periods are read in parts. */
const PART_DAYS = 90;

/** Finished and open executions between two New York trading dates (inclusive). */
export async function scannerExecutions(
  from: string,
  to: string
): Promise<{ executions: SchwabItem[]; skipped: number }> {
  const executions: SchwabItem[] = [];
  let skipped = 0;
  // If any part fails, nothing is returned: a gap would build wrong trades.
  for (let start = from; start <= to; start = shiftDate(start, PART_DAYS)) {
    const last = shiftDate(start, PART_DAYS - 1);
    const part = await readPart(start, last < to ? last : to);
    executions.push(...part.executions);
    skipped += part.skipped;
  }

  executions.sort((a, b) => a.date.localeCompare(b.date) || a.activityId.localeCompare(b.activityId));
  return { executions, skipped };
}

async function readPart(from: string, to: string): Promise<{ executions: SchwabItem[]; skipped: number }> {
  const data = await ask<{ accounts?: { last4: string; transactions: Transaction[] }[] }>(
    `/trades?from=${from}&to=${to}`,
    120_000
  );
  if (!Array.isArray(data.accounts)) throw new ScannerError("The scanner sent an answer EdgeLog can't read.", "other");

  const executions: SchwabItem[] = [];
  let skipped = 0;
  for (const account of data.accounts) {
    // Same account name as before, so saved trades are still recognized.
    const label = `SCHWAB-${account.last4 || "ACCT"}`;
    for (const transaction of account.transactions) {
      const result = transactionToExecutions(transaction, label);
      skipped += result.skipped;
      for (const execution of result.executions) {
        const day = execution.date.slice(0, 10);
        if (day >= from && day <= to) executions.push(execution);
      }
    }
  }

  return { executions, skipped };
}

export type ScannerStatus = {
  // Turned on in this browser, for this EdgeLog user.
  linked: boolean;
  state: "ok" | "login" | "offline" | "old" | "other";
  message: string;
  loginUntil?: string;
  hoursLeft?: number;
};

const OFF: ScannerStatus = { linked: false, state: "offline", message: "" };

async function readStatus(): Promise<ScannerStatus> {
  try {
    const data = await ask<{ schwab: boolean; needs_login?: boolean; login_until?: string }>("/status", 15_000);
    if (!data.schwab) return { linked: true, state: "other", message: "The scanner is not using Schwab right now." };
    const left = data.login_until ? new Date(data.login_until).getTime() - Date.now() : 0;
    return {
      linked: true,
      state: data.needs_login ? "login" : "ok",
      message: data.needs_login ? "The scanner needs a new Schwab sign-in." : "",
      loginUntil: data.login_until,
      hoursLeft: Math.max(0, Math.floor(left / 3_600_000)),
    };
  } catch (error) {
    const known = error instanceof ScannerError;
    return { linked: true, state: known ? error.kind : "other", message: known ? error.message : "Unknown error." };
  }
}

async function userId(): Promise<string> {
  const { data } = await createClient().auth.getUser();
  return data.user?.id || "";
}

function linkedUser(): string {
  try {
    return localStorage.getItem(LINK_KEY) || "";
  } catch {
    return "";
  }
}

function setLinkedUser(id: string) {
  try {
    if (id) localStorage.setItem(LINK_KEY, id);
    else localStorage.removeItem(LINK_KEY);
  } catch {
    // Storage unavailable: it has to be connected again next time.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Connects this browser. Only remembered when the scanner answers. */
export async function linkScanner(): Promise<ScannerStatus> {
  const [status, id] = await Promise.all([readStatus(), userId()]);
  if (id && (status.state === "ok" || status.state === "login")) setLinkedUser(id);
  return status;
}

export const unlinkScanner = () => setLinkedUser("");

/** Never contacts the scanner unless this user connected it in this browser. */
export function useScanner() {
  const [status, setStatus] = useState<ScannerStatus | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      const linked = linkedUser();
      const next = linked && linked === (await userId()) ? await readStatus() : OFF;
      if (!cancelled) setStatus(next);
    }

    void check();
    // The scanner may be started after EdgeLog.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, 2 * 60_000);
    const changed = () => void check();
    window.addEventListener(CHANGED, changed);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener(CHANGED, changed);
    };
  }, [version]);

  return { status, reload };
}

export function untilText(iso: string | undefined): string {
  return iso
    ? new Date(iso).toLocaleString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
}
