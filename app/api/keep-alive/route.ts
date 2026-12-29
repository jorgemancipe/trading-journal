import { createClient } from "@supabase/supabase-js";

// Daily activity so Supabase's Free plan does not pause this project.
// Vercel calls this once a day (see vercel.json). It only READS, signed in as
// nobody, so row level security hides every row. No table data is returned.

export const dynamic = "force-dynamic";

const TABLES = ["trades", "journal_entries", "playbooks", "user_settings"];

// Postgres "permission denied": the database was reached and answered.
const PERMISSION_DENIED = "42501";

export async function GET(request: Request) {
  // Optional: if CRON_SECRET is set in Vercel, only Vercel's own call is allowed.
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  let answered = 0;
  for (const table of TABLES) {
    const { error } = await supabase.from(table).select("*").limit(1);
    if (!error || error.code === PERMISSION_DENIED) {
      answered += 1;
    } else {
      console.error(`keep-alive: ${table} failed:`, error.message);
    }
  }

  const ok = answered === TABLES.length;
  return Response.json(
    { ok, answered, checked: TABLES.length },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
