import { createClient } from "./supabase/client";

/**
 * Commission & fee rates used when an imported file has no commission of
 * its own (DAS exports don't). Stored on the signed-in user's account
 * (Supabase auth user_metadata), so they follow the user across devices
 * and need no database change.
 */
export type CommissionSettings = {
  perShare: number; // $ per share, e.g. 0.005
  perOrder: number; // $ per execution/order, e.g. 1.00
};

export const DEFAULT_COMMISSION: CommissionSettings = {
  perShare: 0,
  perOrder: 0,
};

const METADATA_KEY = "edgelog_commission";

function clean(value: unknown): number {
  const result = Number(value);
  return Number.isFinite(result) && result >= 0 ? result : 0;
}

export function normalizeCommission(value: unknown): CommissionSettings {
  const raw = (value ?? {}) as Partial<CommissionSettings>;
  return { perShare: clean(raw.perShare), perOrder: clean(raw.perOrder) };
}

export async function loadCommissionSettings(): Promise<CommissionSettings> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return normalizeCommission(user?.user_metadata?.[METADATA_KEY]);
}

export async function saveCommissionSettings(
  settings: CommissionSettings
): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.auth.updateUser({
    data: { [METADATA_KEY]: normalizeCommission(settings) },
  });

  if (error) {
    throw error;
  }
}

export function hasCommission(settings: CommissionSettings): boolean {
  return settings.perShare > 0 || settings.perOrder > 0;
}

export function describeCommission(settings: CommissionSettings): string {
  const parts: string[] = [];
  if (settings.perShare > 0) parts.push(`$${settings.perShare} per share`);
  if (settings.perOrder > 0) parts.push(`$${settings.perOrder} per order`);
  return parts.length ? parts.join(" + ") : "$0";
}
