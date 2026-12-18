# Verify: ordering-site

Waits here until the features check (F01) lets `features/ordering-site/` hold
its `VERIFY.md`; it then moves there unchanged.

## Role
A diner on their phone (390 px, signed out) ordering lunch ahead from the
outlet's order page, `/order/:groupId?outlet=<outletId>`, for pickup; and the
outlet manager who opens or pauses online orders on the ordering site settings
page and hands paid orders over from Online orders.

## Working means
- The diner builds a bowl (soup, spice, scoops to at least the outlet's
  lightest bowl), sees every weighed price as RM x.xx/50g, pays once, and gets
  a W call number with when it is ready.
- Paid means paid once: one `online bill issued` and one `online order sent to
  kitchen` per order, never two, never one before every share is held.
- The order reaches its own outlet's kitchen screen and no other outlet's,
  carrying the same W number, pickup or delivery, and each bowl's soup and
  scoops.
- A declined or cancelled checkout charges nothing and leaves the order owed
  at the price locked; an order the host ends gives back what the rail holds.
- A paused or closed ordering site refuses a new order, saying so.
- Not yet true (tracked in issue 698): the online bill reaches only the
  kitchen; landlord feed, suite sales, reconciliation and member history read
  kiosk bills only.

## Steps
1. Front door: `pnpm dev`, then the public order page and owner sign-in lines
   its banner prints.
2. As the owner (desktop): Settings, Ordering site; set the outlet open, pickup
   on, as soon as ready or pickup slots. Bind a kitchen screen to the outlet.
3. As the diner (phone, signed out): open the order page for that outlet, type
   a name, Build my bowl, pick a soup, Fill my tray, add scoops to the minimum,
   Checkout, Pay.
4. At the checkout (online payment emulator, scenario `held`): Pay by card,
   then Back to the order. The page shows Order in, the W number and when it is
   ready.
5. As the kitchen screen: its sync pull (`POST /api/g/<group>/station/sync`
   with its station token) holds one `online order sent to kitchen` with that
   W number. On a running KDS station the board shows it as Online W<n>.
6. Failure paths, by arming the emulator
   (`pnpm pos seam online-payment arm <scenario>`): `declined`, `cancelled`,
   `provider-down`, `timeout`, `late-answer`, `duplicate-webhook`. Each must
   leave the share owed or paid exactly once.
7. As the manager: Online orders lists the paid order; Mark collected once.

Automated:
- Domain and recipes: `pnpm pos ordering-site verify --emulator` (11 checks,
  8 recipes).
- Browser, end to end: `e2e/paid-to-kitchen.spec.ts` (phone order paid at the
  checkout reaches the kitchen screen's pull; page clock pinned with
  `pinClock`), run by `pnpm e2e features/ordering-site/e2e/` or CI's browser
  jobs.

## Record
- Inputs: the owner's setup commands, the diner's taps, the emulator scenario
  and payer (`scripted`, `held`), and the kitchen screen's pull.
- Clock: the diner page is pinned at `E2E.pinnedAt` (4 Nov 2026, 12:00 in
  Kuala Lumpur); the cloud dates commands by its own clock.
- Seed: the test's run tag (`randomUUID().slice(0, 6)`) names the outlet,
  menu items, company and kitchen screen, so runs never share them.
- Until the recorder exists, keep the recipe lines, the `--at` instants and the
  tag with each log, under `features/ordering-site/checks/fixtures/<name>/`
  (record-replay skill).
