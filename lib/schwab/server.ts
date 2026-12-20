import "server-only";
import { createClient } from "../supabase/server";
import { decrypt, encrypt, tokenKeyIsValid } from "./crypto";
import { hadExtras, schwabEnv } from "./env";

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
  return (schwabEnv("SCHWAB_API_BASE") || "https://api.schwabapi.com").replace(
    /\/+$/,
    ""
  );
}

export function isConfigured(): boolean {
  return Boolean(
    schwabEnv("SCHWAB_APP_KEY") &&
      schwabEnv("SCHWAB_APP_SECRET") &&
      schwabEnv("SCHWAB_CALLBACK_URL") &&
      schwabEnv("SCHWAB_TOKEN_KEY")
  );
}

export function isAllowed(email: string | null | undefined): boolean {
  const list = schwabEnv("SCHWAB_ALLOWED_EMAILS")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (list.length === 0) return true;
  return Boolean(email && list.includes(email.trim().toLowerCase()));
}

export type SetupItem = { label: string; ok: boolean; detail: string };

/**
 * Checks the Schwab settings without revealing secrets. The App Key is shown
 * only as its first and last 4 characters (it is already visible in the
 * Schwab sign-in address); the secret and token key are never shown.
 */
export function setupCheck(siteOrigin: string): SetupItem[] {
  const items: SetupItem[] = [];

  const appKey = schwabEnv("SCHWAB_APP_KEY");
  const keyShape = /^[A-Za-z0-9]+$/.test(appKey);
  items.push({
    label: "App Key",
    ok: appKey.length >= 16 && keyShape,
    detail: !appKey
      ? "Missing."
      : `${appKey.length} characters, ${appKey.slice(0, 4)}…${appKey.slice(-4)}` +
        (keyShape ? "" : " — contains characters other than letters and numbers") +
        (hadExtras("SCHWAB_APP_KEY") ? " (extra spaces or quotes were removed)" : ""),
  });

  const secret = schwabEnv("SCHWAB_APP_SECRET");
  items.push({
    label: "Secret",
    ok: secret.length >= 8,
    detail: !secret
      ? "Missing."
      : `${secret.length} characters` +
        (/^[A-Za-z0-9]+$/.test(secret) ? "" : " — contains characters other than letters and numbers") +
        (hadExtras("SCHWAB_APP_SECRET") ? " (extra spaces or quotes were removed)" : ""),
  });

  const callback = schwabEnv("SCHWAB_CALLBACK_URL");
  const expected = `${siteOrigin}/api/schwab/callback`;
  items.push({
    label: "Callback URL",
    ok: callback === expected,
    detail: !callback
      ? `Missing. It should be ${expected}`
      : callback === expected
        ? `${callback} (matches this site)` +
          (hadExtras("SCHWAB_CALLBACK_URL") ? " (extra spaces or quotes were removed)" : "")
        : `${callback} — this site expects ${expected}`,
  });

  items.push({
    label: "Token key",
    ok: tokenKeyIsValid(),
    detail: tokenKeyIsValid() ? "Valid." : "Must be 32 random bytes in base64 (44 characters).",
  });

  return items;
}

export function authorizeUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: schwabEnv("SCHWAB_APP_KEY"),
    redirect_uri: schwabEnv("SCHWAB_CALLBACK_URL"),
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
    `${schwabEnv("SCHWAB_APP_KEY")}:${schwabEnv("SCHWAB_APP_SECRET")}`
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
    redirect_uri: schwabEnv("SCHWAB_CALLBACK_URL"),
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
  symbol: string; // stocks: "AAPL"; options: "AAPL 12/18/26 255C"
  assetType: "STOCK" | "OPTION";
  side: "Buy" | "Sell";
  quantity: number; // shares or contracts
  price: number; // per share (options: premium per share)
  multiplier: number; // 1 for stocks, usually 100 for options
  positionEffect: "OPENING" | "CLOSING" | "";
  account: string;
  commission: number;
  fees: number;
  event: "TRADE" | "EXPIRATION" | "ASSIGNMENT";
};

type Instrument = {
  assetType?: string;
  symbol?: string;
  underlyingSymbol?: string;
  putCall?: string;
  strikePrice?: number;
  expirationDate?: string;
  optionPremiumMultiplier?: number;
};

type TransferItem = {
  instrument?: Instrument;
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
  description?: string;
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

const STOCK_TYPES = ["EQUITY", "COLLECTIVE_INVESTMENT", "ETF"];

function strikeText(value: number): string {
  return Number(value.toFixed(3)).toString();
}

/** "SPY 12/18/26 600C" from Schwab's option fields (or the OCC symbol). */
export function optionLabel(instrument: Instrument): string {
  let underlying = instrument.underlyingSymbol || "";
  let expiry = (instrument.expirationDate || "").slice(0, 10); // YYYY-MM-DD
  let putCall = (instrument.putCall || "").toUpperCase().startsWith("P") ? "P" : "C";
  let strike = isNumber(instrument.strikePrice) ? instrument.strikePrice : NaN;

  // Fallback: OCC symbol "SPY   261218C00600000".
  const occ = (instrument.symbol || "").match(/^(\S+)\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
  if (occ) {
    underlying ||= occ[1];
    expiry ||= `20${occ[2]}-${occ[3]}-${occ[4]}`;
    if (!instrument.putCall) putCall = occ[5];
    if (Number.isNaN(strike)) strike = Number(occ[6]) / 1000;
  }

  const [y, m, d] = expiry.split("-");
  const date = y && m && d ? `${m}/${d}/${y.slice(2)}` : expiry;

  return [underlying.toUpperCase(), date, Number.isNaN(strike) ? "" : `${strikeText(strike)}${putCall}`]
    .filter(Boolean)
    .join(" ");
}

function effect(value: string | undefined): "OPENING" | "CLOSING" | "" {
  const upper = (value || "").toUpperCase();
  return upper === "OPENING" || upper === "CLOSING" ? upper : "";
}

/**
 * One Schwab transaction -> executions. A multi-leg (spread) order can
 * carry several legs in one transaction; each leg becomes its own
 * execution and the transaction's fees are shared by quantity.
 * RECEIVE_AND_DELIVER covers option expirations (closed at $0) and
 * assignments/exercises (option closed at $0 plus the stock delivery).
 */
export function transactionToExecutions(
  transaction: Transaction,
  account: string
): { executions: SchwabExecution[]; skipped: number } {
  const type = transaction.type || "";
  if (type !== "TRADE" && type !== "RECEIVE_AND_DELIVER") return { executions: [], skipped: 0 };
  if (transaction.status && transaction.status !== "VALID") return { executions: [], skipped: 0 };

  const items = transaction.transferItems || [];
  const legs = items.filter(
    (item) =>
      item.instrument?.assetType &&
      item.instrument.assetType !== "CURRENCY" &&
      isNumber(item.amount) &&
      item.amount !== 0
  );

  const when = transaction.time || transaction.tradeDate || "";
  const date = toNewYork(when);
  if (!date || legs.length === 0) return { executions: [], skipped: legs.length };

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

  const hasOption = legs.some((leg) => leg.instrument?.assetType === "OPTION");
  const hasStock = legs.some((leg) => STOCK_TYPES.includes(leg.instrument?.assetType || ""));
  const isDelivery = type === "RECEIVE_AND_DELIVER";
  const totalQty = legs.reduce((sum, leg) => sum + Math.abs(leg.amount!), 0) || 1;

  const executions: SchwabExecution[] = [];
  let skipped = 0;

  legs.forEach((leg, index) => {
    const instrument = leg.instrument!;
    const assetType = instrument.assetType || "";
    const quantity = Math.abs(leg.amount!);
    const share = quantity / totalQty;
    const base = {
      activityId: `${transaction.activityId ?? when}-${index}`,
      orderId: String(transaction.orderId ?? ""),
      date,
      side: (leg.amount! > 0 ? "Buy" : "Sell") as "Buy" | "Sell",
      quantity,
      account,
      commission: Number((commission * share).toFixed(4)),
      fees: Number((fees * share).toFixed(4)),
    };

    if (assetType === "OPTION") {
      const multiplier =
        isNumber(instrument.optionPremiumMultiplier) && instrument.optionPremiumMultiplier > 0
          ? instrument.optionPremiumMultiplier
          : 100;

      let price = 0;
      if (!isDelivery) {
        price = isNumber(leg.price)
          ? leg.price
          : isNumber(leg.cost) && quantity
            ? Math.abs(leg.cost) / (quantity * multiplier)
            : NaN;
        if (!isNumber(price) || price < 0) {
          skipped++;
          return;
        }
      }

      executions.push({
        ...base,
        symbol: optionLabel(instrument),
        assetType: "OPTION",
        price,
        multiplier,
        // An expiration/assignment always closes the option.
        positionEffect: isDelivery ? "CLOSING" : effect(leg.positionEffect),
        event: isDelivery ? (hasStock ? "ASSIGNMENT" : "EXPIRATION") : "TRADE",
      });
      return;
    }

    if (STOCK_TYPES.includes(assetType) && instrument.symbol) {
      // Stock delivered by an assignment/exercise is priced at the strike.
      const strike = legs.find((other) => other.instrument?.assetType === "OPTION")?.instrument?.strikePrice;
      const price = isNumber(leg.price)
        ? leg.price
        : isDelivery && hasOption && isNumber(strike)
          ? strike
          : isNumber(leg.cost) && quantity
            ? Math.abs(leg.cost) / quantity
            : NaN;

      if (!isNumber(price) || price <= 0) {
        skipped++;
        return;
      }

      executions.push({
        ...base,
        symbol: instrument.symbol.toUpperCase(),
        assetType: "STOCK",
        price,
        multiplier: 1,
        positionEffect: effect(leg.positionEffect),
        event: isDelivery ? "ASSIGNMENT" : "TRADE",
      });
      return;
    }

    skipped++; // futures, bonds, mutual funds, etc.
  });

  return { executions, skipped };
}

export const MAX_RANGE_DAYS = 365;

/**
 * Stock and option executions between two New York trading dates
 * (inclusive), across all linked accounts. Schwab allows up to one year
 * per request.
 */
export async function executionsForRange(from: string, to: string): Promise<{
  executions: SchwabExecution[];
  skipped: number;
}> {
  const token = await accessToken();

  const accounts = await schwabGet<{ accountNumber?: string; hashValue?: string }[]>(
    "/accounts/accountNumbers",
    token
  );

  const start = newYorkToUtc(from, "00:00:00").toISOString();
  const end = newYorkToUtc(to, "23:59:59").toISOString();

  const executions: SchwabExecution[] = [];
  let skipped = 0;

  for (const account of accounts) {
    if (!account.hashValue) continue;

    // Show only the last 4 digits of the account number.
    const label = `SCHWAB-${String(account.accountNumber || "").slice(-4) || "ACCT"}`;

    for (const types of ["TRADE", "RECEIVE_AND_DELIVER"]) {
      const params = new URLSearchParams({ startDate: start, endDate: end, types });
      const transactions = await schwabGet<Transaction[]>(
        `/accounts/${encodeURIComponent(account.hashValue)}/transactions?${params.toString()}`,
        token
      );

      for (const transaction of transactions || []) {
        const result = transactionToExecutions(transaction, label);
        skipped += result.skipped;
        for (const execution of result.executions) {
          const day = execution.date.slice(0, 10);
          if (day >= from && day <= to) executions.push(execution);
        }
      }
    }
  }

  executions.sort((a, b) => a.date.localeCompare(b.date) || a.activityId.localeCompare(b.activityId));
  return { executions, skipped };
}
