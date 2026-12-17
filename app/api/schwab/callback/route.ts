import { NextResponse, type NextRequest } from "next/server";
import { sameString } from "../../../../lib/schwab/crypto";
import {
  connectWithCode,
  currentUser,
  isAllowed,
  isConfigured,
} from "../../../../lib/schwab/server";

export const dynamic = "force-dynamic";

/** Schwab sends the user back here after they sign in on Schwab's site. */
export async function GET(request: NextRequest) {
  const settings = new URL("/settings", request.url);
  const params = request.nextUrl.searchParams;
  const expected = request.cookies.get("schwab_oauth_state")?.value || "";
  const state = params.get("state") || "";
  const code = params.get("code") || "";

  const finish = (result: string) => {
    settings.searchParams.set("schwab", result);
    const response = NextResponse.redirect(settings);
    response.cookies.set("schwab_oauth_state", "", { path: "/api/schwab", maxAge: 0 });
    return response;
  };

  if (!isConfigured()) return finish("not_configured");

  const { user } = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!isAllowed(user.email)) return finish("not_allowed");

  // Reject anything that did not start from this browser's Connect click.
  if (!expected || !state || !sameString(expected, state)) return finish("state_mismatch");
  if (params.get("error") || !code) return finish("cancelled");

  try {
    await connectWithCode(code);
    return finish("connected");
  } catch (error) {
    console.error("Schwab connect failed:", error instanceof Error ? error.message : error);
    return finish("error");
  }
}
