import { NextResponse } from "next/server";
import {
  currentUser,
  executionsForRange,
  MAX_RANGE_DAYS,
  isAllowed,
  isConfigured,
  SchwabAuthError,
} from "../../../../lib/schwab/server";
import { sameOrigin } from "../../../../lib/schwab/origin";

export const dynamic = "force-dynamic";

/** Read-only: stock and option executions between two trading dates. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Bad origin." }, { status: 403 });

  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!isConfigured()) return NextResponse.json({ error: "Schwab is not set up yet." }, { status: 400 });
  if (!isAllowed(user.email)) return NextResponse.json({ error: "Schwab is not enabled for this account." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as {
    from?: string;
    to?: string;
    date?: string;
  };
  const to = String(body.to || body.date || "");
  const from = String(body.from || to);
  const valid = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime());

  if (!valid(from) || !valid(to) || from > to) {
    return NextResponse.json({ error: "Choose a valid date range (From must be on or before To)." }, { status: 400 });
  }

  const days = (new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000;
  if (days > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: "Schwab allows up to one year per import. Choose a shorter range." }, { status: 400 });
  }

  try {
    const result = await executionsForRange(from, to);
    return NextResponse.json(result);
  } catch (error) {
    const reconnect = error instanceof SchwabAuthError;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Schwab request failed.", reconnect },
      { status: reconnect ? 401 : 502 }
    );
  }
}
