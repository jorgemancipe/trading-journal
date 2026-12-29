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
let started = false;
const listeners = new Set<() => void>();

function publish(names: AccountNames) {
  current = names;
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
    publish(normalize(session?.user.user_metadata?.[METADATA_KEY]));
  });
  // The saved session can be older than a name changed on another device.
  void supabase.auth.getUser().then(({ data }) => {
    if (data.user) publish(normalize(data.user.user_metadata?.[METADATA_KEY]));
  });
}

export function useAccountNames(): AccountNames {
  useEffect(start, []);
  return useSyncExternalStore(subscribe, () => current, () => NONE);
}

export async function saveAccountNames(names: AccountNames): Promise<void> {
  const clean = normalize(names);
  const { error } = await createClient().auth.updateUser({ data: { [METADATA_KEY]: clean } });
  if (error) throw error;
  publish(clean);
}
