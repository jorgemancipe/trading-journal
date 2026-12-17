import { NextResponse } from "next/server";
import {
  currentUser,
  getConnection,
  isAllowed,
  isConfigured,
} from "../../../../lib/schwab/server";

export const dynamic = "force-dynamic";

/** Connection status only — never returns tokens. */
export async function GET() {
  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const configured = isConfigured();
  const allowed = isAllowed(user.email);

  if (!configured || !allowed) {
    return NextResponse.json({ configured, allowed, connected: false });
  }

  try {
    const row = await getConnection();
    if (!row) return NextResponse.json({ configured, allowed, connected: false });

    const expiresAt = new Date(row.refresh_expires_at).getTime();
    const msLeft = expiresAt - Date.now();

    return NextResponse.json({
      configured,
      allowed,
      connected: msLeft > 0,
      expired: msLeft <= 0,
      connectedAt: row.connected_at,
      expiresAt: row.refresh_expires_at,
      hoursLeft: Math.max(0, Math.floor(msLeft / 3_600_000)),
    });
  } catch (error) {
    return NextResponse.json(
      { configured, allowed, connected: false, error: error instanceof Error ? error.message : "Error" },
      { status: 500 }
    );
  }
}
