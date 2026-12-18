# Verify: online-payment (seam)

Waits here until the features check (F01) lets `seams/online-payment/` hold
its `VERIFY.md`; it then moves there unchanged.

## Role
The diner paying for an online order at the rail's checkout (Curlec, or the
emulator in local and test), and the outlet manager who handles a payment
that failed or was left hanging.

## Working means
- One rail order per share payment: opening it twice with the same key gives
  the same order, never a second charge.
- Held, captured, released and failed are read from the rail's own payment
  fields, from either the webhook or a resolve, and the same answer heard
  twice changes nothing.
- A webhook whose signature does not match is refused.
- A test key (`rzp_test_`) only in local and test; a live key
  (`rzp_live_`) only in production (adapters/index.ts refuses the rest).
- Known gap: Curlec's `open` answers a `script` checkout (Standard Checkout),
  which the order page cannot open yet: it shows "Something went wrong". Until
  the page opens it, a Curlec payment cannot be finished from the site.

## Steps
1. Contract: `pnpm vitest run seams/online-payment` (every adapter runs
   `port/tests/contract.ts`; Curlec's against a scripted HTTP fake).
2. Emulator, from the terminal: `pnpm pos seam online-payment arm <scenario>`
   for each of held, held-wallet, declined, cancelled, released,
   provider-down, timeout, late-answer, capture-fails, webhook-only,
   resolve-only, duplicate-webhook; then a diner order through the page
   (ordering-site recipe, docs/verify/ordering-site.md).
3. Curlec test mode (not yet run): `ONLINE_PAYMENT=curlec` with
   `CURLEC_KEY_ID=rzp_test_...`, `CURLEC_KEY_SECRET`, `CURLEC_WEBHOOK_SECRET`
   from the Curlec dashboard's test mode, `MAKAN_ENV=test`; the webhook
   pointed at `/webhooks/online-payment/curlec`; pay with a Curlec test card;
   check one `share payment held`, then `captured`, one online bill, one
   kitchen order; then a declined test card and a cancel.

## Record
- Inputs: the open, resolve, capture and release calls with the rail's raw
  answers (ids replaced with test values), each webhook's raw body and
  signature header, and the scenario armed.
- Clock: each answer's `at`; the cloud's clock as recorded.
- No card data beyond type and last 4 digits; no real phone or email.
- Recordings go under `seams/online-payment/port/tests/fixtures/<name>/`.
