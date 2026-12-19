# Trade charts — setup

Each trade can be opened as a candlestick chart (1m, 5m, 15m, Daily, New York
time) with arrows at the entry and exit. Candles come from **Massive**
(formerly Polygon.io), free plan.

Where to find the charts:

- **Trades → Trade History:** click a symbol or the **Chart** button.
- **Journal:** pick a date; under **Trades on this day**, click a trade.

## 1. Free Massive API key

1. Sign up at **massive.com** (free plan, no card needed).
2. Open the dashboard → **API Keys** and copy your key.

Free plan: end-of-day data (charts of today's trades fill in after the close),
2 years of history, about 5 chart loads per minute. Past days are cached, so
each chart is downloaded only once.

## 2. Vercel

Vercel → project → **Settings → Environment Variables** (Production):

| Name | Value |
|---|---|
| `MASSIVE_API_KEY` | your Massive key |

Never put the key in chat, GitHub or a `NEXT_PUBLIC_` variable. Then
**Deployments → ⋯ → Redeploy**.

## 3. Supabase: save exit times (for the exit arrow)

In each Supabase project (test and production): **SQL Editor → New query**,
paste `supabase/trades_exit_date.sql`, **Run**.

EdgeLog works before this step too: trades just save without an exit time.
Trades imported before this step show the exit as a price line instead of an
arrow.

## Notes

- Options: the chart shows the underlying stock (e.g. AMD for
  `AMD 01/15/27 530C`); arrows mark when the option was opened and closed.
- Index options (SPX, NDX, ...) can't be charted on the free plan.
- Manually entered trades without a time of day show the daily chart.
