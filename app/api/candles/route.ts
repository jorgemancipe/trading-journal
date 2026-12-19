import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "../../../lib/supabase/server";
import { newYorkChartSeconds, newYorkParts, newYorkToday } from "../../../lib/marketTime";

export const dynamic = "force-dynamic";

/**
 * Price candles for trade charts, from Massive (formerly Polygon.io).
 * The API key (MASSIVE_API_KEY) stays on the server. Read-only.
 *
 * GET /api/candles?symbol=AMD&interval=5m&from=2026-12-18&to=2026-12-18
 */

const INTERVALS: Record<string, { multiplier: number; timespan: "minute" | "day"; maxDays: number }> = {
  "1m": { multiplier: 1, timespan: "minute", maxDays: 7 },
  "5m": { multiplier: 5, timespan: "minute", maxDays: 20 },
  "15m": { multiplier: 15, timespan: "minute", maxDays: 45 },
  "1d": { multiplier: 1, timespan: "day", maxDays: 800 },
};

// Index options (SPX, NDX, ...) need index data, not available on the free plan.
const INDEX_ROOTS = new Set(["SPX", "SPXW", "NDX", "NDXP", "RUT", "RUTW", "VIX", "VIXW", "XSP", "DJX"]);

function base(): string {
  return (process.env.MASSIVE_API_BASE || "https://api.massive.com").replace(/\/+$/, "");
}

function validDay(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime());
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const key = process.env.MASSIVE_API_KEY || "";
  if (!key) {
    return NextResponse.json({ configured: false, error: "Chart data is not set up yet." }, { status: 503 });
  }

  const params = request.nextUrl.searchParams;
  const symbol = String(params.get("symbol") || "").trim().toUpperCase();
  const interval = String(params.get("interval") || "5m");
  const from = String(params.get("from") || "");
  const to = String(params.get("to") || "");
  const spec = INTERVALS[interval];

  if (!/^[A-Z][A-Z.]{0,9}$/.test(symbol)) {
    return NextResponse.json({ error: "Unsupported symbol." }, { status: 400 });
  }
  if (INDEX_ROOTS.has(symbol)) {
    return NextResponse.json(
      { error: `Charts for ${symbol} (an index) are not available on the free data plan.` },
      { status: 400 }
    );
  }
  if (!spec || !validDay(from) || !validDay(to) || from > to) {
    return NextResponse.json({ error: "Invalid chart range." }, { status: 400 });
  }

  const days = (new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000;
  if (days > spec.maxDays) {
    return NextResponse.json({ error: "Chart range too long for this interval." }, { status: 400 });
  }

  const url =
    `${base()}/v2/aggs/ticker/${encodeURIComponent(symbol)}/range/${spec.multiplier}/${spec.timespan}/${from}/${to}` +
    `?adjusted=true&sort=asc&limit=50000&apiKey=${encodeURIComponent(key)}`;

  // Finished days never change: cache them for good. Ranges that include
  // today refresh every 5 minutes.
  const finished = to < newYorkToday();
  const tag = `candles:${symbol}:${interval}:${from}:${to}`;

  let response: Response;
  try {
    response = await fetch(url, {
      next: { revalidate: finished ? false : 300, tags: [tag] },
    });
  } catch {
    return NextResponse.json({ error: "Could not reach the chart data service." }, { status: 502 });
  }

  if (!response.ok) {
    revalidateTag(tag, { expire: 0 }); // never keep an error in the cache
    const status = response.status;
    const error =
      status === 429
        ? "Chart data limit reached (free plan: 5 charts per minute). Try again in a minute."
        : status === 401 || status === 403
          ? "The chart data key was rejected, or this data is not included in your plan."
          : `Chart data service error (${status}).`;
    return NextResponse.json({ error }, { status: status === 429 ? 429 : 502 });
  }

  const data = (await response.json().catch(() => ({}))) as {
    results?: { t: number; o: number; h: number; l: number; c: number; v?: number }[];
  };

  const bars = (data.results || []).map((bar) =>
    spec.timespan === "day"
      ? {
          // Daily bars may be stamped the evening before; +6h lands on the trading day.
          time: newYorkParts(bar.t + 6 * 3_600_000).date,
          open: bar.o,
          high: bar.h,
          low: bar.l,
          close: bar.c,
          volume: bar.v ?? 0,
        }
      : {
          time: newYorkChartSeconds(bar.t),
          open: bar.o,
          high: bar.h,
          low: bar.l,
          close: bar.c,
          volume: bar.v ?? 0,
        }
  );

  return NextResponse.json(
    { symbol, interval, bars },
    { headers: { "Cache-Control": finished ? "private, max-age=86400" : "private, max-age=60" } }
  );
}
