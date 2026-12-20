/**
 * Chart indicators computed from the candles already on screen.
 * Times are chart seconds in New York time, so a day is floor(time / 86400).
 */

export type IndicatorBar = {
  time: number | string;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type LinePoint = { time: number | string; value: number };

/** Exponential moving average, seeded with the simple average of the first `period` closes. */
export function ema(bars: IndicatorBar[], period: number): LinePoint[] {
  if (bars.length < period) return [];
  const k = 2 / (period + 1);
  let value = 0;
  for (let i = 0; i < period; i += 1) value += bars[i].close;
  value /= period;

  const points: LinePoint[] = [{ time: bars[period - 1].time, value }];
  for (let i = period; i < bars.length; i += 1) {
    value = bars[i].close * k + value * (1 - k);
    points.push({ time: bars[i].time, value });
  }
  return points;
}

/**
 * Intraday VWAP that starts fresh each New York day with its first candle
 * (pre-market included, from 4:00 a.m.). Uses the typical price (H+L+C)/3.
 */
export function vwap(bars: IndicatorBar[]): LinePoint[] {
  const points: LinePoint[] = [];
  let day = Number.NaN;
  let priceVolume = 0;
  let volume = 0;

  for (const bar of bars) {
    if (typeof bar.time !== "number") continue;
    const barDay = Math.floor(bar.time / 86_400);
    if (barDay !== day) {
      day = barDay;
      priceVolume = 0;
      volume = 0;
    }
    const typical = (bar.high + bar.low + bar.close) / 3;
    priceVolume += typical * bar.volume;
    volume += bar.volume;
    if (volume > 0) points.push({ time: bar.time, value: priceVolume / volume });
  }
  return points;
}
