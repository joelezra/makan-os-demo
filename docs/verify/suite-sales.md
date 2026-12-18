# Verify: suite-sales

## Role
A stock manager or an owner who needs each outlet's sales on our own kiosks
to take stock out of the outlet's stock location, with no one keying sales
into WMS. There is no page to press: the bridge runs when a station closes
its business day.

## Working means
- When a station of a live outlet closes its business day, the outlet's sold
  lines for that day are recorded at its stock location once (WMS
  `record outlet sales`), a bowl counted once as grams of its soup base.
- Three stations closing the same day record it once; a reopen, more sales
  and a second close replace the day, giving the earlier figures' stock back
  first.
- A refund moves no stock.
- A test outlet's sales never move stock.
- Never: a day counted twice into stock, a WMS-only group running the bridge.

## Steps
1. Front door: `pnpm dev`, sign in as the owner; WMS's Sales in page shows
   what the bridge recorded and when each outlet's day was last recorded.
2. On the emulator (test trading): `pnpm pos suite-sales verify --emulator`.
   Its recipe pays an order at KM Test and closes the day: no sales are
   recorded and no stock moves (a test outlet).
3. Live trading, the path that moves stock, is proven by the cloud test:
   `pnpm vitest run features/suite-sales/cloud/tests/bridge.test.ts` (kiosks
   upload bills and closes through the ingest route; u1's close records the
   day, u2's records nothing more, a reopen and a sale replace the day, a
   refund changes nothing).
4. The folds on fixed events: `pnpm vitest run features/suite-sales/domain/tests`.

## Record
With each log keep the commit sha, the recipe lines and their `--at`
instants, and for the cloud test its fixed event list (it is already a
recording: bills and closes with fixed times). Recordings go in
`features/suite-sales/checks/fixtures/<recipe>/`
(`.claude/skills/record-replay`).

Not yet covered: online bills (they reach only the kitchen today, issue 698),
so an ordering-site bowl does not move stock.

Last run: `pnpm pos suite-sales verify --emulator` at 5f38ec8, 2026-12-16:
1 check and 1 recipe passed.
