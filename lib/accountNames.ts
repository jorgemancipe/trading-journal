import { useEffect, useSyncExternalStore } from "react";

import { accountId, brokerKey } from "./accountView";
import { createClient } from "./supabase/client";

/**
 * The user's own names for accounts, e.g. "SCHWAB|SCHWAB-1234" -> "Roth IRA".
 * Display only: trades keep their real account, so imports still recognize
 * them. Stored like the commission rates (Supabase auth user_metadata).
 */
export type AccountNames = Record<string, string>;

export const MAX_NAME = 30;
const METADATA_KEY = "edgelog_account_names";
const NONE: AccountNames = {};

/** Last 4 digits of the Schwab account that DAS trades through. */
const DAS_KEY = "edgelog_das_schwab_last4";
const last4 = (value: unknown) => (/^\d{4}$/.test(String(value ?? "")) ? String(value) : "");

export const nameKey = (broker: string, account: string) =>
  `${brokerKey({ broker })}|${accountId({ account })}`;

function normalize(value: unknown): AccountNames {
  if (!value || typeof value !== "object") return NONE;
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, name]) => [key, String(name ?? "").trim().slice(0, MAX_NAME)])
      .filter(([, name]) => name)
  );
}

let current = NONE;
let dasAccount = "";
let started = false;
const listeners = new Set<() => void>();

function publish(metadata: Record<string, unknown> | undefined) {
  current = normalize(metadata?.[METADATA_KEY]);
  dasAccount = last4(metadata?.[DAS_KEY]);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function start() {
  if (started) return;
  started = true;
  const supabase = createClient();
  // Names belong to one login: replaced on every sign-in, cleared on sign-out.
  supabase.auth.onAuthStateChange((_event, session) => {
    publish(session?.user.user_metadata);
  });
  // The saved session can be older than a name changed on another device.
  void supabase.auth.getUser().then(({ data }) => {
    if (data.user) publish(data.user.user_metadata);
  });
}

export function useAccountNames(): AccountNames {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, () => current, () => NONE);
}

/** Empty = not chosen: DAS trades are then compared with every Schwab account. */
export function useDasAccount(): string {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, () => dasAccount, () => "");
}

/** The saved choice, for the automatic import. */
export async function loadDasAccount(): Promise<string> {
  const { data } = await createClient().auth.getUser();
  return last4(data.user?.user_metadata?.[DAS_KEY]);
}

export async function saveAccountNames(names: AccountNames, dasLast4: string): Promise<void> {
  const metadata = { [METADATA_KEY]: normalize(names), [DAS_KEY]: last4(dasLast4) };
  const { error } = await createClient().auth.updateUser({ data: metadata });
  if (error) throw error;
  publish(metadata);
}
