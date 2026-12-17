import { NextResponse } from "next/server";
import {
  currentUser,
  executionsForDate,
  isAllowed,
  isConfigured,
  SchwabAuthError,
} from "../../../../lib/schwab/server";
import { sameOrigin } from "../../../../lib/schwab/origin";

export const dynamic = "force-dynamic";

/** Read-only: returns the stock executions for one trading date. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Bad origin." }, { status: 403 });

  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!isConfigured()) return NextResponse.json({ error: "Schwab is not set up yet." }, { status: 400 });
  if (!isAllowed(user.email)) return NextResponse.json({ error: "Schwab is not enabled for this account." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { date?: string };
  const date = String(body.date || "");

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Choose a valid trading date." }, { status: 400 });
  }

  try {
    const result = await executionsForDate(date);
    return NextResponse.json(result);
  } catch (error) {
    const reconnect = error instanceof SchwabAuthError;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Schwab request failed.", reconnect },
      { status: reconnect ? 401 : 502 }
    );
  }
}
