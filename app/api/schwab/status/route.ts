import { NextResponse } from "next/server";
import {
  currentUser,
  getConnection,
  isAllowed,
  isConfigured,
  setupCheck,
} from "../../../../lib/schwab/server";

export const dynamic = "force-dynamic";

/** Connection status only — never returns tokens. */
function siteOrigin(request: Request): string {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") || "https";
  return host ? `${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}` : new URL(request.url).origin;
}

export async function GET(request: Request) {
  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const configured = isConfigured();
  const allowed = isAllowed(user.email);

  if (!allowed) {
    return NextResponse.json({ configured, allowed, connected: false });
  }

  // Only the allowed owner sees the setup check (no secret values in it).
  const setup = setupCheck(siteOrigin(request));

  if (!configured) {
    return NextResponse.json({ configured, allowed, connected: false, setup });
  }

  try {
    const row = await getConnection();
    if (!row) return NextResponse.json({ configured, allowed, connected: false, setup });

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
      // The setup check is only needed (and shown) while not connected.
      ...(msLeft > 0 ? {} : { setup }),
    });
  } catch (error) {
    return NextResponse.json(
      { configured, allowed, connected: false, setup, error: error instanceof Error ? error.message : "Error" },
      { status: 500 }
    );
  }
}
