"use client";

import { useCallback, useEffect, useState } from "react";

export type SchwabStatus = {
  configured: boolean;
  allowed: boolean;
  connected: boolean;
  expired?: boolean;
  connectedAt?: string;
  expiresAt?: string;
  hoursLeft?: number;
  error?: string;
  setup?: { label: string; ok: boolean; detail: string }[];
};

/** Reads /api/schwab/status (never contains tokens). */
export function useSchwabStatus() {
  const [status, setStatus] = useState<SchwabStatus | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/schwab/status", { cache: "no-store" })
      .then((response) => (response.ok || response.status === 500 ? response.json() : null))
      .then((data: SchwabStatus | null) => {
        if (!cancelled) setStatus(data);
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });

    return () => {
      cancelled = true;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);

  return { status, reload };
}

export function timeLeftLabel(hours: number): string {
  if (hours >= 48) return `${Math.floor(hours / 24)} days`;
  if (hours >= 24) return "1 day";
  if (hours >= 1) return `${hours} hour${hours === 1 ? "" : "s"}`;
  return "less than an hour";
}
