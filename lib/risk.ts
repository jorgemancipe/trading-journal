import { chartSymbol } from "./marketTime";

/**
 * Risk and R-multiples.
 * - A trade's own risk (from a stop price entered in its review, or entered
 *   manually) wins.
 * - Otherwise the default "Risk Per Trade" from Settings is used.
 */

export type RiskSource = "trade" | "default" | "none";

type RiskTrade = {
  symbol: string;
  entry: number;
  quantity: number;
  risk?: number;
  profit: number;
};

/** Contract size: 100 for options (charted as their underlying), else 1. */
export function contractSize(symbol: string): number {
  return chartSymbol(String(symbol)).isOption ? 100 : 1;
}

/** Dollar risk from a stop price: |entry − stop| × quantity × contract size. */
export function riskFromStop(trade: Pick<RiskTrade, "symbol" | "entry" | "quantity">, stop: number): number {
  const risk = Math.abs(Number(trade.entry) - stop) * Math.abs(Number(trade.quantity) || 0) * contractSize(trade.symbol);
  return Number(risk.toFixed(2));
}

export function tradeRisk(trade: RiskTrade, defaultRisk: number): { risk: number; source: RiskSource } {
  const own = Math.abs(Number(trade.risk) || 0);
  if (own > 0) return { risk: own, source: "trade" };
  if (defaultRisk > 0) return { risk: defaultRisk, source: "default" };
  return { risk: 0, source: "none" };
}

/** Profit in R, or null when no risk is known. */
export function rMultiple(trade: RiskTrade, defaultRisk: number): number | null {
  const { risk } = tradeRisk(trade, defaultRisk);
  return risk > 0 ? (Number(trade.profit) || 0) / risk : null;
}
