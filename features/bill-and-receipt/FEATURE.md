# bill-and-receipt

A diner builds a bill at an unattended station (the kiosk): start a draft,
then for each bowl (up to 6, friends paying together) pick the base and the
spice and add it to the order, which takes its weight from the scale; add
add-ons and drinks, remove a bowl if need be, then open the bill (review
order). A draft holds one voucher or one cash voucher card at most. Every
amount comes from the money engine (`lineAmount`,
`subtotal`, and `priceBill` for the discount, through `draftDiscount`); the
total after it is the domain's `afterDiscount`, so screens do no money math.
The tender (`domain/tender-*.ts`) prices the locked draft once on `payment
attempted`, and an approval for exactly that amount gives `payment confirmed`
and `bill issued` with its receipt number; a RM 0.00 bill is issued with no
payment step. Card and QR both run on the card terminal: the station's card
charge effect asks it once (the emulator on a test outlet, the X990 on a
kiosk). A member QR is checked with the cloud (crm's `identifyAtKiosk`); the member
stays in the station's session, while the buzzer, the clips and the dining
option are frozen on the attempt (`payment attempted`).

The receipt (`domain/receipt-*.ts`): each issued bill is a row of
`issued-receipts` on the kiosk that issued it. Staff at the counter (an owner,
or an outlet manager of that outlet, no manager approval) reprint it with
`reprint receipt`, which records who asked on the envelope and refuses a bill
the kiosk never issued (`unknown bill`). The kiosk's staff PIN menu that will
issue it is not built yet; the recipe issues it as staff at the kiosk. The station effect `print a receipt`
prints the copy on the printer from what the bill was issued with: the same
receipt number and figures, marked COPY, the card by its type and last 4 only.
It never calls the card terminal, so a reprint works with the terminal down.
Paper out or no printer retries for 2 minutes, then records `receipt not
printed` with why (`paper out`, `offline`, else `gave up`; a bill the kiosk
holds no receipt of records nothing, since that command is refused `unknown
bill` too). The same effect prints each paid bill's first receipt by itself,
keyed by its `bill issued` event (the row's `billIssuedEventId`), unless the
outlet's `receipt-printing` says `when staff ask` (`set receipt printing`, in
the command center's payment settings; every bill by default). The first
print waits up to 3 s for the bill's cashback (`look up cashback to collect`,
which asks the cloud's CRM) and, when it comes, prints what the lowest tier
earns and the QR to collect it under the payment; with the cloud down it
prints at once without. The QR's single-use code is kept in the kiosk's
memory only (a one-time value, `cashback to collect`), for that print and
the paid screen, and is written nowhere. A copy never carries the QR.
The receipt effect makes every kiosk run the printer, so a live kiosk needs a
printer device adapter (seams/printer/device, not built yet) before it opens
sales: F16 keeps it closed while the printer runs its emulator.
docs/design/2026-11-18-kiosk-payments/RATIONALE.md says why. MAP.gen.md lists
what the code declares.

## Words

- **Draft**: an order at an unattended station before payment is confirmed. It
  ends with no bill on Start over, when idle (mvp.md rule 9), when the
  business day closes mid-order, or when its payment is not completed (an
  attempt abandoned after it parks).
- **Weight lock**: a bowl's net grams taken from one steady reading of the
  station's scale with a good checksum, as the diner adds the bowl to the
  order (`weigh bowl`). Nobody types a weight (mvp.md rule 10). Change on the
  bill opens the order again with its bowls as weighed; to change a bowl's
  weight the diner removes the bowl and weighs it again.
- **Minimum weight**: an outlet setting, default 200 g. Under it the lock is
  refused with the grams still missing. It is never a minimum charge.
- **Stated per 50 g**: every weighed price a customer sees, on the kiosk's
  menu, bowl sheet and bill and on the printed receipt, reads per 50 g, as
  "RM3.50/50g" (the owner's rule, 2026-12-12; `STATED_PER_GRAMS`). Display
  only: the menu keeps its tariff per 100 g and the money engine prices by it.
  A per-100 g tariff that is not whole sen per 50 g is rounded half up for the
  words only. The per-outlet choice of 50 or 100 g is gone; its `tariff unit
  set` events stay readable and nothing folds them.

## Decisions

- Draft commands are decided on the station (`authority: 'station'`), against
  its own store, offline if need be; their events are station-raised and carry
  the money-rules version.
- Each event that changes the bill states the subtotal it stands at, from the
  money engine, so the bill reads from the events and never adds up by itself;
  while the draft holds a voucher or card, it states the re-priced discount
  too. `draft ended` changes no bill and carries no subtotal.
- The lock refuses in the order the kiosk explains why Review is off: no bowl,
  the last bowl still on the scale (a next bowl waits until the plate has read
  empty, from the scale seam's `emptiedSinceTaken`, so one bowl is never added
  twice), unsteady, a failed reading, under the minimum, no base, no spice (only
  on a base that offers one; `pick spice` is refused on a base that offers none).
- A voucher or card prices over every bowl of the order (Joel via KDS, 19 Nov
  2026): a minimum in grams counts all the bowls together; free grams are one
  order-level amount, at most all the bowls' grams, never one bowl's; a bowl
  removed below the minimum leaves the voucher on, taking nothing off. Every
  soup has the same tariff today. If tariffs ever differ, free grams come off
  the dearest grams first (not built: today they come off in the order the
  bowls were added, which prices the same at one tariff).
- Only the station (a device actor) works a draft; only a manager sets the
  minimum.
- A close ends the drafts of the closed day through the station reaction `end
  drafts of a closed day`, reading `open-drafts`: a draft whose own business
  day is closed or ended ends with `day closed`; a draft of the next day keeps
  going (business-day-close.md B6). `business day closed` carries no list of
  ended drafts; each `draft ended` is the record.
