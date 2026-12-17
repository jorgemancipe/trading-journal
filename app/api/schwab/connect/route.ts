import { NextResponse } from "next/server";
import { newState } from "../../../../lib/schwab/crypto";
import {
  authorizeUrl,
  currentUser,
  isAllowed,
  isConfigured,
} from "../../../../lib/schwab/server";

export const dynamic = "force-dynamic";

/** Starts the Schwab sign-in: sends the user to Schwab's own login page. */
export async function GET(request: Request) {
  const settings = new URL("/settings", request.url);
  const { user } = await currentUser();

  if (!user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (!isConfigured()) {
    settings.searchParams.set("schwab", "not_configured");
    return NextResponse.redirect(settings);
  }

  if (!isAllowed(user.email)) {
    settings.searchParams.set("schwab", "not_allowed");
    return NextResponse.redirect(settings);
  }

  const state = newState();
  const response = NextResponse.redirect(authorizeUrl(state));

  response.cookies.set("schwab_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/schwab",
    maxAge: 600,
  });

  return response;
}
