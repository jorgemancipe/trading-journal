# Schwab connection — setup

EdgeLog can import stock trades straight from Schwab (read-only), including
Schwab's exact fees. The feature stays switched off until steps 1–3 are done.

## 1. Schwab app (developer.schwab.com)

The existing app **Jorge's Scanner** (Accounts and Trading Production) is reused.
Its Callback URL list must include, exactly:

```
https://trading-journal-chi-eight.vercel.app/api/schwab/callback
```

Wait until the app shows **Ready For Use** again.

## 2. Database table (Supabase)

In each Supabase project (test and production): **SQL Editor → New query**,
paste the contents of `supabase/schwab_connections.sql`, click **Run**.

## 3. Vercel environment variables

Vercel → project → **Settings → Environment Variables**, environment
**Production**. Never put these in chat, GitHub or any `NEXT_PUBLIC_` variable.

| Name | Value |
|---|---|
| `SCHWAB_APP_KEY` | App Key from the Schwab app details |
| `SCHWAB_APP_SECRET` | Secret from the Schwab app details |
| `SCHWAB_CALLBACK_URL` | `https://trading-journal-chi-eight.vercel.app/api/schwab/callback` |
| `SCHWAB_TOKEN_KEY` | 32 random bytes, base64 — generate with the command below |
| `SCHWAB_ALLOWED_EMAILS` | Your EdgeLog login email (only these accounts may connect) |

Generate `SCHWAB_TOKEN_KEY` in a Codespaces terminal:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Copy the output straight into Vercel. If this key is ever changed, existing
Schwab connections stop working; just click **Connect Schwab** again.

Then **Deployments → ⋯ on the latest → Redeploy** so the variables take effect.

## 4. Use it

- **Settings → Schwab Connection → Connect Schwab** → sign in on Schwab's site
  and pick your account(s).
- **Trades → Trade Import Tools → Broker Source: Schwab (automatic)** → pick
  the date → **Import from Schwab** → review → **Append New Trades**.
- Schwab requires signing in again every 7 days. The sidebar shows a reminder
  in the last 24 hours, and **Reconnect Schwab** takes one click.

## How it is protected

- Your Schwab password is only ever typed on Schwab's own website.
- Schwab tokens are encrypted (AES-256-GCM) before they are stored, are only
  readable by your own account (Row Level Security), and never reach the browser.
- The sign-in uses a one-time `state` check, so a forged link cannot connect
  someone else's Schwab account to yours.
- Imports are read-only and go through the same preview and duplicate checks
  as file imports. A trade already imported from a DAS file is skipped when
  it shows up again from Schwab.
- Only stock/ETF trades are imported for now; options are listed as skipped.
