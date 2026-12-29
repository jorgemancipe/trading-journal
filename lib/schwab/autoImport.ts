import type { Trade } from "../../app/context/TradesContext";
import { accountId, brokerKey, isPaperTrade } from "../accountView";
import {
  buildTrades,
  crossSourceIdentity,
  shiftDate,
  stableHash,
  tradeIdentity,
  type BuiltTrade,
  type Execution,
  type Side,
} from "../tradeBuilder";

/** One Schwab execution. */
export type SchwabItem = {
  activityId: string;
  orderId: string;
  date: string;
  symbol: string;
  assetType: "STOCK" | "OPTION";
  side: Side;
  quantity: number;
  price: number;
  multiplier: number;
  positionEffect: "OPENING" | "CLOSING" | "";
  account: string;
  commission: number;
  fees: number;
  event: "TRADE" | "EXPIRATION" | "ASSIGNMENT";
};

export function schwabToExecutions(items: SchwabItem[]): Execution[] {
  return items.map((item, index) => ({
    id: stableHash(`schwab|${item.activityId}`),
    date: item.date,
    symbol: item.symbol,
    side: item.side,
    quantity: item.quantity,
    price: item.price,
    broker: "Schwab",
    account: item.account,
    route: "",
    commission: item.commission,
    fees: item.fees,
    orderId: item.orderId,
    originalIndex: index,
    multiplier: item.multiplier || 1,
    positionEffect: item.positionEffect,
  }));
}

/** Read this far back, so positions held for weeks are matched correctly. */
const READ_DAYS = 60;
/** Add trades finished in this many days (more if EdgeLog wasn't opened). */
const ADD_DAYS = 7;

const isSchwab = (trade: Trade) =>
  String(trade.broker || "").trim().toUpperCase() === "SCHWAB" && !isPaperTrade(trade);
const day = (value: unknown) => String(value || "").slice(0, 10);

/**
 * The days to read and add. A day counts once it is over (8:00 p.m. New York,
 * after extended hours), so a trade still in progress is never saved half done.
 */
export function autoImportRange(saved: Trade[], now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const today = `${get("year")}-${get("month")}-${get("day")}`;

  const to = Number(get("hour")) >= 20 ? today : shiftDate(today, -1);
  const from = shiftDate(to, -READ_DAYS);

  // Continue from the newest Schwab trade, even after weeks away.
  let addSince = shiftDate(to, -ADD_DAYS);
  const newest = saved.filter(isSchwab).reduce((max, trade) => {
    const value = day(trade.exitDate || trade.date);
    return value > max ? value : max;
  }, "");
  if (newest && newest < addSince) addSince = newest > from ? newest : from;

  return { from, to, addSince };
}

/**
 * True when one trade is from DAS and the other from a Schwab account that DAS
 * does not trade through, so they can't be the same trade. `dasLast4` is the
 * Schwab account DAS uses (Settings > Account names); empty = not known.
 */
export function separateFromDas(a: Trade, b: Trade, dasLast4: string): boolean {
  const schwab = brokerKey(a) === "SCHWAB" ? a : b;
  const other = schwab === a ? b : a;
  return brokerKey(other) === "DAS" && notDasAccount(schwab, dasLast4);
}

function notDasAccount(schwabTrade: Trade, dasLast4: string): boolean {
  const last4 = accountId(schwabTrade).match(/^SCHWAB-(\d{4})$/)?.[1];
  return Boolean(dasLast4 && last4 && last4 !== dasLast4);
}

/**
 * The DAS account trades through Schwab: a symbol and day saved from a DAS
 * file is already complete, even if the fills were split differently.
 */
export function savedFromDasFile(saved: Trade[], dasLast4: string): (trade: Trade) => boolean {
  const key = (trade: Trade, date: unknown) => `${String(trade.symbol).trim().toUpperCase()}|${day(date)}`;
  const days = new Set(
    saved
      .filter((trade) => String(trade.broker || "").trim().toUpperCase() === "DAS" && !isPaperTrade(trade))
      .map((trade) => key(trade, trade.date))
  );
  return (trade) =>
    !notDasAccount(trade, dasLast4) &&
    (days.has(key(trade, trade.date)) || days.has(key(trade, trade.exitDate)));
}

/**
 * True for a trade that shares time with a saved Schwab trade of the same
 * account and symbol which this reading doesn't explain. The same fills were
 * probably grouped differently before, so adding it could count them twice.
 */
export function overlapsSaved(built: Trade[], saved: Trade[]): (trade: Trade) => boolean {
  const builtKeys = new Set(built.map((trade) => trade.sourceKey));
  const builtIdentities = new Set(built.map(tradeIdentity));
  const group = (trade: Trade) => `${accountId(trade)}|${String(trade.symbol).trim().toUpperCase()}`;
  const unexplained = new Map<string, Trade[]>();
  for (const trade of saved) {
    if (!isSchwab(trade) || builtKeys.has(trade.sourceKey || "") || builtIdentities.has(tradeIdentity(trade))) continue;
    unexplained.set(group(trade), [...(unexplained.get(group(trade)) || []), trade]);
  }

  const start = (trade: Trade) => String(trade.date).slice(0, 19);
  const end = (trade: Trade) => String(trade.exitDate || trade.date).slice(0, 19);
  return (trade) =>
    (unexplained.get(group(trade)) || []).some(
      (other) => start(trade) === start(other) || (start(trade) < end(other) && start(other) < end(trade))
    );
}

export type AutoImportPlan = {
  add: BuiltTrade[];
  // Already saved from a DAS file: importing the day again would count it twice.
  savedFromDas: BuiltTrade[];
  // Overlaps a saved Schwab trade but isn't the same. Needs a look.
  unclear: BuiltTrade[];
};

/** Decides what the automatic import may add. When in doubt, it adds nothing. */
export function planAutoImport(
  items: SchwabItem[],
  saved: Trade[],
  addSince: string,
  dasLast4: string
): AutoImportPlan {
  const built = buildTrades(schwabToExecutions(items), { multiDay: true }).trades;

  const savedKeys = new Set(saved.map((trade) => trade.sourceKey).filter(Boolean));
  const savedIdentities = new Set(saved.map(tradeIdentity));
  const isSaved = (trade: Trade) =>
    savedKeys.has(trade.sourceKey) || savedIdentities.has(tradeIdentity(trade));

  // The same trade saved from another source.
  const otherSources = new Map<string, Trade[]>();
  for (const trade of saved) {
    if (isSchwab(trade) || isPaperTrade(trade)) continue;
    const key = crossSourceIdentity(trade);
    otherSources.set(key, [...(otherSources.get(key) || []), trade]);
  }

  const inDas = savedFromDasFile(saved, dasLast4);

  const overlaps = overlapsSaved(built, saved);

  const plan: AutoImportPlan = { add: [], savedFromDas: [], unclear: [] };

  for (const trade of built) {
    if (trade.open || day(trade.exitDate) < addSince || isSaved(trade)) continue;

    if (
      inDas(trade) ||
      otherSources
        .get(crossSourceIdentity(trade))
        ?.some((other) => !separateFromDas(trade, other, dasLast4))
    ) {
      plan.savedFromDas.push(trade);
    } else if (overlaps(trade)) {
      plan.unclear.push(trade);
    } else {
      plan.add.push(trade);
    }
  }

  return plan;
}

/* ---- On/off, last check. Kept in this browser. ---- */

const OFF_KEY = "edgelog.autoSchwab.off";
const LAST_KEY = "edgelog.autoSchwab.last";
export const AUTO_SCHWAB_EVENT = "edgelog:auto-schwab";

// again: worth trying soon (the scanner wasn't running).
export type LastCheck = { at: string; ok: boolean; text: string; again?: boolean };

function read(key: string): string {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the check still works, it just isn't remembered.
  }
  window.dispatchEvent(new Event(AUTO_SCHWAB_EVENT));
}

export const autoSchwabOn = () => read(OFF_KEY) !== "1";
export const setAutoSchwabOn = (on: boolean) => write(OFF_KEY, on ? "" : "1");

export const lastCheckText = () => read(LAST_KEY);
export function lastCheck(): LastCheck | null {
  try {
    return JSON.parse(read(LAST_KEY)) as LastCheck;
  } catch {
    return null;
  }
}
export const saveLastCheck = (value: LastCheck) => write(LAST_KEY, JSON.stringify(value));

export function onAutoSchwabChange(listener: () => void) {
  window.addEventListener(AUTO_SCHWAB_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(AUTO_SCHWAB_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
