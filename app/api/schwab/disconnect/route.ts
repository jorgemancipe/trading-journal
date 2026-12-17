import { NextResponse } from "next/server";
import { currentUser, disconnect } from "../../../../lib/schwab/server";
import { sameOrigin } from "../../../../lib/schwab/origin";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Bad origin." }, { status: 403 });

  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  await disconnect();
  return NextResponse.json({ ok: true });
}
