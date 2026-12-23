/** Turns Schwab transactions (read through the scanner) into executions. */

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

export type Transaction = {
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
