/**
 * Helpers for New York (market) time. Charts show New York wall-clock
 * time, so bar timestamps are shifted to "New York time written as UTC",
 * which is what the chart library displays.
 */

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** New York wall-clock parts for a UTC instant. */
export function newYorkParts(epochMs: number) {
  const parts = formatter.formatToParts(new Date(epochMs));
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

/** Seconds for the chart: New York wall-clock time treated as UTC. */
export function newYorkChartSeconds(epochMs: number): number {
  const { date, time } = newYorkParts(epochMs);
  return Math.floor(new Date(`${date}T${time}Z`).getTime() / 1000);
}

/** Today's date in New York (YYYY-MM-DD). */
export function newYorkToday(): string {
  return newYorkParts(Date.now()).date;
}

/**
 * A trade's stored date/time, read as New York wall-clock time.
 * EdgeLog saves imported times as New York local time; a value that has
 * no time of day (manual entries) gives hasTime = false.
 */
export function parseTradeTime(value: string | undefined | null): {
  day: string;
  hasTime: boolean;
  chartSeconds: number;
} | null {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return null;

  const [, day, hh, mm, ss] = match;
  const hasTime = Boolean(hh) && !(hh === "00" && mm === "00" && (!ss || ss === "00"));
  const time = hasTime ? `${hh}:${mm}:${ss || "00"}` : "00:00:00";

  return {
    day,
    hasTime,
    chartSeconds: Math.floor(new Date(`${day}T${time}Z`).getTime() / 1000),
  };
}

/**
 * The stock symbol to chart for a trade: the trade's symbol for stocks,
 * the underlying for option names like "AMD 01/15/27 530C".
 */
export function chartSymbol(symbol: string): { symbol: string; isOption: boolean } {
  const text = String(symbol || "").trim().toUpperCase();
  const option = text.match(/^([A-Z.]+)\s\d{2}\/\d{2}\/\d{2}\s[\d.]+(?:\/[\d.]+)?[CP]$/);
  return option ? { symbol: option[1], isOption: true } : { symbol: text, isOption: false };
}

/** YYYY-MM-DD shifted by a number of days. */
export function shiftDay(day: string, days: number): string {
  const value = new Date(`${day}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
