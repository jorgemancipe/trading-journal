import "server-only";
import { createClient } from "../supabase/server";
import { decrypt, encrypt } from "./crypto";

/**
 * Schwab Trader API (Individual) — server-side helpers.
 *
 * Required Vercel environment variables (server only, never NEXT_PUBLIC):
 *   SCHWAB_APP_KEY       App Key from developer.schwab.com
 *   SCHWAB_APP_SECRET    Secret from developer.schwab.com
 *   SCHWAB_CALLBACK_URL  https://<site>/api/schwab/callback (must match the app exactly)
 *   SCHWAB_TOKEN_KEY     32 random bytes, base64 (encrypts stored tokens)
 * Optional:
 *   SCHWAB_ALLOWED_EMAILS  comma-separated emails allowed to connect
 *   SCHWAB_API_BASE        override of https://api.schwabapi.com (testing only)
 */

const REFRESH_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export function apiBase(): string {
  return (process.env.SCHWAB_API_BASE || "https://api.schwabapi.com").replace(
    /\/+$/,
    ""
  );
}

export function isConfigured(): boolean {
  return Boolean(
    process.env.SCHWAB_APP_KEY &&
      process.env.SCHWAB_APP_SECRET &&
      process.env.SCHWAB_CALLBACK_URL &&
      process.env.SCHWAB_TOKEN_KEY
  );
}

export function isAllowed(email: string | null | undefined): boolean {
  const list = (process.env.SCHWAB_ALLOWED_EMAILS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (list.length === 0) return true;
  return Boolean(email && list.includes(email.trim().toLowerCase()));
}

export function authorizeUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.SCHWAB_APP_KEY || "",
    redirect_uri: process.env.SCHWAB_CALLBACK_URL || "",
    state,
  });

  return `${apiBase()}/v1/oauth/authorize?${params.toString()}`;
}

export async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { supabase, user };
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
};

async function requestToken(body: Record<string, string>): Promise<TokenResponse> {
  const basic = Buffer.from(
    `${process.env.SCHWAB_APP_KEY}:${process.env.SCHWAB_APP_SECRET}`
  ).toString("base64");

  const response = await fetch(`${apiBase()}/v1/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(body).toString(),
    cache: "no-store",
  });

  const data = (await response.json().catch(() => ({}))) as TokenResponse;

  if (!response.ok || !data.access_token) {
    throw new SchwabAuthError(
      data.error_description || data.error || `Schwab sign-in failed (${response.status}).`
    );
  }

  return data;
}

export class SchwabAuthError extends Error {}

/** Exchange the code from the callback and save the (encrypted) tokens. */
export async function connectWithCode(code: string): Promise<void> {
  const { supabase, user } = await currentUser();
  if (!user) throw new SchwabAuthError("Not signed in to EdgeLog.");

  const token = await requestToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: process.env.SCHWAB_CALLBACK_URL || "",
  });

  if (!token.refresh_token) {
    throw new SchwabAuthError("Schwab did not return a refresh token.");
  }

  const now = Date.now();

  const { error } = await supabase.from("schwab_connections").upsert(
    {
      user_id: user.id,
      access_token: encrypt(token.access_token!),
      refresh_token: encrypt(token.refresh_token),
      access_expires_at: new Date(now + (token.expires_in ?? 1800) * 1000).toISOString(),
      refresh_expires_at: new Date(now + REFRESH_LIFETIME_MS).toISOString(),
      connected_at: new Date(now).toISOString(),
      updated_at: new Date(now).toISOString(),
    },
    { onConflict: "user_id" }
  );

  if (error) throw new Error(`Could not save the Schwab connection: ${error.message}`);
}

type ConnectionRow = {
  user_id: string;
  access_token: string;
  refresh_token: string;
  access_expires_at: string;
  refresh_expires_at: string;
  connected_at: string;
};

export async function getConnection(): Promise<ConnectionRow | null> {
  const { supabase, user } = await currentUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("schwab_connections")
    .select("user_id, access_token, refresh_token, access_expires_at, refresh_expires_at, connected_at")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) throw new Error(`Could not read the Schwab connection: ${error.message}`);
  return (data as ConnectionRow | null) ?? null;
}

export async function disconnect(): Promise<void> {
  const { supabase, user } = await currentUser();
  if (!user) return;
  await supabase.from("schwab_connections").delete().eq("user_id", user.id);
}

/** A valid access token, refreshing it with the refresh token when needed. */
async function accessToken(): Promise<string> {
  const row = await getConnection();
  if (!row) throw new SchwabAuthError("Schwab is not connected.");

  if (new Date(row.refresh_expires_at).getTime() <= Date.now()) {
    throw new SchwabAuthError("Your weekly Schwab sign-in has expired. Reconnect Schwab.");
  }

  if (new Date(row.access_expires_at).getTime() - 60_000 > Date.now()) {
    return decrypt(row.access_token);
  }

  const token = await requestToken({
    grant_type: "refresh_token",
    refresh_token: decrypt(row.refresh_token),
  });

  const { supabase } = await currentUser();
  await supabase
    .from("schwab_connections")
    .update({
      access_token: encrypt(token.access_token!),
      // Schwab may return the same refresh token; it does not extend the 7 days.
      refresh_token: encrypt(token.refresh_token || decrypt(row.refresh_token)),
      access_expires_at: new Date(Date.now() + (token.expires_in ?? 1800) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", row.user_id);

  return token.access_token!;
}

async function schwabGet<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${apiBase()}/trader/v1${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
  });

  if (response.status === 401) {
    throw new SchwabAuthError("Schwab rejected the sign-in. Reconnect Schwab.");
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Schwab request failed (${response.status}). ${text.slice(0, 200)}`);
  }

  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// Trades
// ---------------------------------------------------------------------------

export type SchwabExecution = {
  activityId: string;
  orderId: string;
  date: string; // New York local time, YYYY-MM-DDTHH:mm:ss
  symbol: string;
  side: "Buy" | "Sell";
  quantity: number;
  price: number;
  account: string;
  commission: number;
  fees: number;
};

type TransferItem = {
  instrument?: { assetType?: string; symbol?: string };
  amount?: number;
  cost?: number;
  price?: number;
  fee?: number;
  feeType?: string;
  positionEffect?: string;
};

type Transaction = {
  activityId?: number | string;
  orderId?: number | string;
  time?: string;
  tradeDate?: string;
  type?: string;
  status?: string;
  accountNumber?: string;
  transferItems?: TransferItem[];
};

/** Convert any Schwab time string to New York local "YYYY-MM-DDTHH:mm:ss". */
export function toNewYork(value: string): string {
  const normalized = value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
}

/** UTC instant for a New York wall-clock time on a given date. */
function newYorkToUtc(date: string, time: string): Date {
  const guess = new Date(`${date}T${time}Z`);
  const shown = toNewYork(guess.toISOString());
  const offset = new Date(`${shown}Z`).getTime() - guess.getTime();
  return new Date(guess.getTime() - offset);
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

export function transactionToExecution(
  transaction: Transaction,
  account: string
): SchwabExecution | null {
  if (transaction.type !== "TRADE") return null;
  if (transaction.status && transaction.status !== "VALID") return null;

  const items = transaction.transferItems || [];
  const security = items.find(
    (item) =>
      item.instrument?.assetType &&
      item.instrument.assetType !== "CURRENCY" &&
      isNumber(item.amount) &&
      item.amount !== 0
  );

  if (!security || !security.instrument?.symbol) return null;

  // Only stocks/ETFs for now; options and other assets are skipped.
  const assetType = security.instrument.assetType || "";
  if (!["EQUITY", "COLLECTIVE_INVESTMENT", "ETF"].includes(assetType)) return null;

  const quantity = Math.abs(security.amount!);
  const price = isNumber(security.price)
    ? security.price
    : isNumber(security.cost) && quantity
      ? Math.abs(security.cost) / quantity
      : 0;

  if (!quantity || !price) return null;

  let commission = 0;
  let fees = 0;

  for (const item of items) {
    if (item.feeType) {
      const amount = Math.abs(item.cost ?? item.amount ?? 0);
      if (item.feeType.toUpperCase().includes("COMMISSION")) commission += amount;
      else fees += amount;
    }
    if (isNumber(item.fee)) fees += Math.abs(item.fee);
  }

  const when = transaction.time || transaction.tradeDate || "";
  const date = toNewYork(when);
  if (!date) return null;

  return {
    activityId: String(transaction.activityId ?? `${when}-${security.instrument.symbol}`),
    orderId: String(transaction.orderId ?? ""),
    date,
    symbol: security.instrument.symbol.toUpperCase(),
    side: security.amount! > 0 ? "Buy" : "Sell",
    quantity,
    price,
    account,
    commission: Number(commission.toFixed(4)),
    fees: Number(fees.toFixed(4)),
  };
}

/** All stock executions for one New York trading date, across linked accounts. */
export async function executionsForDate(date: string): Promise<{
  executions: SchwabExecution[];
  skipped: number;
}> {
  const token = await accessToken();

  const accounts = await schwabGet<{ accountNumber?: string; hashValue?: string }[]>(
    "/accounts/accountNumbers",
    token
  );

  const start = newYorkToUtc(date, "00:00:00").toISOString();
  const end = newYorkToUtc(date, "23:59:59").toISOString();

  const executions: SchwabExecution[] = [];
  let skipped = 0;

  for (const account of accounts) {
    if (!account.hashValue) continue;

    const params = new URLSearchParams({ startDate: start, endDate: end, types: "TRADE" });
    const transactions = await schwabGet<Transaction[]>(
      `/accounts/${encodeURIComponent(account.hashValue)}/transactions?${params.toString()}`,
      token
    );

    // Show only the last 4 digits of the account number.
    const label = `SCHWAB-${String(account.accountNumber || "").slice(-4) || "ACCT"}`;

    for (const transaction of transactions || []) {
      const execution = transactionToExecution(transaction, label);
      if (execution && execution.date.startsWith(date)) executions.push(execution);
      else if (transaction.type === "TRADE") skipped++;
    }
  }

  executions.sort((a, b) => a.date.localeCompare(b.date));
  return { executions, skipped };
}
