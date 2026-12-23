/**
 * Which trades EdgeLog is showing.
 *
 *   "real"          every real-money account (the default)
 *   "real:SCHWAB"   real accounts, one broker only
 *   "paper"         practice trades (Alpaca Paper)
 *   "all"           everything together
 *
 * A trade is practice when its account name contains the word "paper".
 * Nothing in the database changes: this only decides what is displayed.
 */

export const PAPER_ACCOUNT = "Alpaca Paper";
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
  return /\bpaper\b/i.test(String(trade.account || ""));
}

/** "Schwab", "schwab " -> "SCHWAB"; no broker -> "MANUAL". */
export function brokerKey(trade: TradeSource): string {
  return String(trade.broker || "").trim().toUpperCase() || "MANUAL";
}

export function brokerName(key: string): string {
  return BROKER_NAMES[key] || key;
}

export function filterByView<T extends TradeSource>(trades: T[], view: string): T[] {
  if (view === "all") return trades;
  if (view === "paper") return trades.filter(isPaperTrade);

  const real = trades.filter((trade) => !isPaperTrade(trade));
  if (!view.startsWith("real:")) return real;

  const broker = view.slice("real:".length);
  return real.filter((trade) => brokerKey(trade) === broker);
}

/** Brokers that have real trades, most trades first. */
export function realBrokers(trades: TradeSource[]): { key: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const trade of trades) {
    if (isPaperTrade(trade)) continue;
    const key = brokerKey(trade);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** A saved broker that no longer has trades falls back to all real accounts. */
export function resolveView(view: string, trades: TradeSource[]): string {
  if (view === "all" || view === "paper" || view === "real") return view;
  if (view.startsWith("real:")) {
    const broker = view.slice("real:".length);
    if (realBrokers(trades).some((item) => item.key === broker)) return view;
  }
  return DEFAULT_VIEW;
}

export function viewLabel(view: string): string {
  if (view === "all") return "Real and practice together";
  if (view === "paper") return PAPER_ACCOUNT;
  if (view.startsWith("real:")) return brokerName(view.slice("real:".length));
  return "All real accounts";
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
