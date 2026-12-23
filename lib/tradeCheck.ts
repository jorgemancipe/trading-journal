import type { Trade } from "../app/context/TradesContext";
import { contractSize } from "./risk";

/**
 * Finds records that make the totals wrong. Only looks; changes nothing.
 */

const num = (value: unknown) => Number(value) || 0;
const cents = (value: number) => Number(value.toFixed(2));

/** Everything about the trade itself, including its full date and time. */
function exactKey(trade: Trade): string {
  return [
    trade.date,
    trade.exitDate || "",
    String(trade.symbol).trim().toUpperCase(),
    String(trade.direction || trade.side || "").toUpperCase(),
    num(trade.quantity),
    num(trade.entry),
    num(trade.exit),
    num(trade.profit),
    String(trade.broker || "").toUpperCase(),
    String(trade.account || "").toUpperCase(),
    Boolean(trade.open),
  ].join("|");
}

/** The copy with the most of your own work on it is the one to keep. */
function reviewScore(trade: Trade): number {
  return (
    (trade.grade ? 4 : 0) +
    (trade.stop ? 2 : 0) +
    (trade.strategy && trade.strategy !== "IMPORT" ? 2 : 0) +
    (trade.screenshotUrl ? 1 : 0)
  );
}

export function findExtraCopies(trades: Trade[]): { keep: Trade; extra: Trade }[] {
  const groups = new Map<string, Trade[]>();
  for (const trade of trades) {
    const key = exactKey(trade);
    groups.set(key, [...(groups.get(key) || []), trade]);
  }

  const result: { keep: Trade; extra: Trade }[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const keep = group.reduce((best, trade) => (reviewScore(trade) > reviewScore(best) ? trade : best));
    for (const extra of group) if (extra !== keep) result.push({ keep, extra });
  }
  return result;
}

/**
 * Finished trades built by the importer whose profit does not equal
 * (exit - entry) x quantity. Older imports got this wrong when part of a
 * position was sold and more was added afterwards.
 */
export function findMiscalculated(trades: Trade[]): { trade: Trade; gross: number; net: number }[] {
  const result: { trade: Trade; gross: number; net: number }[] = [];
  for (const trade of trades) {
    if (trade.open || trade.source !== "BUILT_FROM_EXECUTIONS" || !(num(trade.exit) > 0)) continue;
    const short = String(trade.direction || trade.side || "").toUpperCase();
    const sign = short === "SHORT" || short === "SELL" ? -1 : 1;
    const gross = cents((num(trade.exit) - num(trade.entry)) * num(trade.quantity) * contractSize(trade.symbol) * sign);
    if (Math.abs(gross - num(trade.grossProfit)) <= 0.02) continue;
    result.push({ trade, gross, net: cents(gross - num(trade.commission) - num(trade.fees)) });
  }
  return result;
}

/**
 * Old imports skipped short sales (side "SS"), so a whole day of trading could
 * be saved as one big Long that never closed. Once that day is imported again,
 * the old record is outdated. It only counts as outdated when the finished
 * trades of the same account, symbol and day contain exactly the same shares
 * bought, at the same average price.
 */
export function findReplaced(trades: Trade[]): { trade: Trade; by: Trade[] }[] {
  // The July importer labelled unfinished trades differently.
  const built = trades.filter(
    (trade) => trade.source === "BUILT_FROM_EXECUTIONS" || trade.source === "OPEN_POSITION_FROM_EXECUTIONS"
  );
  const isShort = (trade: Trade) =>
    ["SHORT", "SELL"].includes(String(trade.direction || trade.side || "").toUpperCase());
  const dayKey = (trade: Trade) =>
    [trade.broker, trade.account, trade.symbol, String(trade.date).slice(0, 10)]
      .map((part) => String(part || "").trim().toUpperCase())
      .join("|");

  const result: { trade: Trade; by: Trade[] }[] = [];
  for (const trade of built) {
    if (!trade.open || isShort(trade) || !(num(trade.quantity) > 0)) continue;
    const by = built.filter((other) => !other.open && dayKey(other) === dayKey(trade));

    // A long buys at its entry; a short buys at its exit.
    const bought = by.reduce((sum, other) => sum + num(other.quantity), 0);
    const paid = by.reduce(
      (sum, other) => sum + num(other.quantity) * num(isShort(other) ? other.exit : other.entry),
      0
    );
    if (Math.abs(bought - num(trade.quantity)) > 1e-6) continue;
    if (Math.abs(paid / bought - num(trade.entry)) > 0.0002) continue;
    result.push({ trade, by });
  }
  return result;
}

/** Still marked open: the exit is missing, so the profit is not final. */
export function findUnfinished(trades: Trade[]): Trade[] {
  return trades.filter((trade) => trade.open);
}
