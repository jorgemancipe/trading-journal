/**
 * Which trades EdgeLog is showing.
 *
 *   "real"          every real-money account (the default)
 *   "real:SCHWAB"   real accounts, one broker only
 *   "paper"         every practice account
 *   "paper:DAS"     practice, one account only (DAS Paper, Alpaca day trading,
 *                   Alpaca XSP spreads)
 *   "all"           everything together
 *
 * A trade is practice when its account name contains the word "paper", or is
 * a DAS simulator account (TRPCT followed by numbers).
 * Nothing in the database changes: this only decides what is displayed.
 */

export const PAPER_ACCOUNT = "Alpaca Paper";
/** The separate Alpaca paper account that only trades XSP credit spreads. */
export const XSP_ACCOUNT = "Alpaca Paper XSP";

const XSP_KEY = "ALPACA XSP";
/** These practice accounts always have a button, even before the first import. */
const ALWAYS_SHOWN = ["ALPACA", XSP_KEY];
export const DEFAULT_VIEW = "real";

const STORAGE_KEY = "edgelog.accountView";

type TradeSource = { broker?: string | null; account?: string | null };

const BROKER_NAMES: Record<string, string> = {
  DAS: "DAS Trader",
  IBKR: "Interactive Brokers",
  THINKORSWIM: "Thinkorswim",
  SCHWAB: "Schwab",
  ALPACA: "Alpaca",
  MANUAL: "Manual entry",
};

export function isPaperTrade(trade: TradeSource): boolean {
  const account = String(trade.account || "").trim();
  return /\bpaper\b/i.test(account) || /^TRPCT\d+$/i.test(account);
}

/** "Schwab", "schwab " -> "SCHWAB"; no broker -> "MANUAL". */
export function brokerKey(trade: TradeSource): string {
  return String(trade.broker || "").trim().toUpperCase() || "MANUAL";
}

/** Like brokerKey, but the two Alpaca practice accounts stay separate. */
export function accountKey(trade: TradeSource): string {
  const key = brokerKey(trade);
  return key === "ALPACA" && isPaperTrade(trade) && /\bXSP\b/i.test(String(trade.account || ""))
    ? XSP_KEY
    : key;
}

export function brokerName(key: string): string {
  return BROKER_NAMES[key] || key;
}

/** "DAS" -> "DAS Paper", for practice accounts. */
export function paperName(key: string): string {
  if (key === "ALPACA") return "Alpaca Day Trading";
  if (key === XSP_KEY) return "Alpaca XSP Spreads";
  return key === "DAS" ? "DAS Paper" : `${brokerName(key)} Paper`;
}

export function filterByView<T extends TradeSource>(trades: T[], view: string): T[] {
  if (view === "all") return trades;

  const paper = view === "paper" || view.startsWith("paper:");
  const group = trades.filter((trade) => isPaperTrade(trade) === paper);

  const broker = view.split(":")[1];
  return broker ? group.filter((trade) => accountKey(trade) === broker) : group;
}

/** Brokers with real trades, or practice accounts, most trades first. */
export function brokersIn(trades: TradeSource[], paper: boolean): { key: string; count: number }[] {
  const counts = new Map<string, number>(paper ? ALWAYS_SHOWN.map((key) => [key, 0]) : []);
  for (const trade of trades) {
    if (isPaperTrade(trade) !== paper) continue;
    const key = accountKey(trade);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** A saved broker that no longer has trades falls back to its whole group. */
export function resolveView(view: string, trades: TradeSource[]): string {
  if (view === "all" || view === "paper" || view === "real") return view;
  const [group, broker] = view.split(":");
  if (broker && (group === "real" || group === "paper")) {
    const known = brokersIn(trades, group === "paper").some((item) => item.key === broker);
    return known ? view : group;
  }
  return DEFAULT_VIEW;
}

/* The choice is remembered in this browser. */
const listeners = new Set<() => void>();
let memoryView: string | null = null;

export function readView(): string {
  if (memoryView !== null) return memoryView;
  try {
    memoryView = window.localStorage.getItem(STORAGE_KEY) || DEFAULT_VIEW;
  } catch {
    memoryView = DEFAULT_VIEW;
  }
  return memoryView;
}

export function saveView(view: string): void {
  memoryView = view;
  try {
    window.localStorage.setItem(STORAGE_KEY, view);
  } catch {
    // Still works for this visit.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeView(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
