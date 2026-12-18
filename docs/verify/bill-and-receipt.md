# Verify: bill-and-receipt

The module is `features/bill-and-receipt`. This recipe sits here, not beside
the code as VISION.md rule 6 asks, because the features check (F01) refuses
a `VERIFY.md` or a fixture in a feature folder; it moves there unchanged once
Platform and Stations lets F01 hold them.

The kiosk sale: a diner builds an order at the unattended station, pays it on
the card terminal (card or the terminal's QR), and gets a bill, a receipt and
a kitchen ticket. Refunds and the terminal's settlement are in this module
too; their recipes are listed at the end.

## Role

- **A diner at the kiosk** (the main role): orders one or more bowls, drinks
  and add-ons, scans a buzzer, pays, takes the receipt and waits for the
  buzzer.
- **A staff member at the kiosk**: reprints a receipt.
- **The outlet manager in the command center**: sees payment alerts, resolves
  a parked card payment, records refunds.

## Working means

For the diner, from first tap to paid in under a minute, and:

- The total the screen shows, the amount the terminal is asked for, the
  amount on the bill and the amount on the receipt are the same sen
  (`payment attempted`, `payment confirmed`, `bill issued` and the printed
  `Total` agree).
- A bill exists only when the terminal approved exactly what was asked, or
  the total is RM 0.00. A decline, nothing presented, a timeout or a wrong
  amount leaves no bill and charges nothing that stays charged.
- Never charged twice: no second sale goes to the terminal while one is
  open, and a late or stale answer never makes a bill.
- The receipt prints by itself (unless the outlet prints only when staff
  ask): buzzer big on top, `Receipt no.`, the bowl's weight at the price per
  50 g, the card by type and last 4 only, and the cashback QR when the cloud
  answers in time.
- A receipt number is taken only when the payment confirms: an unpaid order
  leaves no gap, and two kiosks in one outage never share a number.
- No event, row, log or receipt holds a card number, an expiry or a
  cardholder name.
- The paid order reaches the kitchen (`kitchen-display`'s ticket) with its
  buzzer, its bowls and how the diner eats.

## Steps

### 1. On the emulator (every change; about 5 minutes)

From the repo root, after `sh tools/cloud-setup.sh` in a cloud sandbox:

```sh
pnpm pos bill-and-receipt verify --emulator
```

Every recipe drives the demo shop's test outlet **KM Test**, kiosk `u1`
(and `u2` for the two-kiosk cases), as the diner at the station's executor,
on a pinned clock (`--at` on every line). It must end with
`recipes N passed, 0 failed, 0 pending; nothing unexercised`.

The kiosk sale, step by step, as the recipes play it (copy any line from
`features/bill-and-receipt/MAP.gen.md` to drive it by hand):

1. `bill-and-receipt start-draft --station u1`: the diner taps start.
2. `pick-base`, `pick-spice`, then `seam scale feed 486` and `weigh-bowl`:
   one bowl at its steady weight; `seam scale feed 0` before the next bowl.
3. Add-ons and drinks; `review-order` opens the bill.
4. `seam card-terminal arm approve` (or a failure scenario below), then
   `start-tender-attempt --rail card` (or `--rail qr`).
5. `show draft-payments` and `show issued-receipts`: the bill with its
   receipt number; `seam printer inbox --key <bill issued event>`: the paper.

Device scenarios to arm (the failure paths, not only the happy one):

| Seam | Scenario | What must hold |
|---|---|---|
| card-terminal | `approve`, `wallet-approve` | bill issued, receipt prints |
| card-terminal | `decline`, `card-not-presented` | order stays open, tries left shown, no bill |
| card-terminal | `timeout` | attempt parks with its buzzer, abandoned after 10 min, manager alerted |
| card-terminal | `amount-differs`, `late-answer-after-abandon` | declined or recorded, void sent, never a bill |
| card-terminal | `terminal-offline` | a reprint still works |
| scale | `checksum-error`, `stable` | no bowl taken on a bad reading |
| cloud-link | `offline` | the sale and its receipt go on, no cashback QR, no voucher discount |
| printer | `paper-out`, `offline` | retries 2 min, then `receipt not printed`; staff reprint |

### 2. In a laptop browser (a screen change)

`pnpm station:web`, then the address Expo prints: the demo shop's kiosk
`u1`, every seam on its emulator. Play the diner at tablet width:
Touch to start, Dine in, weigh a bowl with the panel at the bottom (place a
weight), pick base and spice, add a drink, Continue to payment, scan a
buzzer (`KM-BZ-` code in the panel), Pay, then the paid screen with the
buzzer number big. Repeat with the terminal armed to decline once.

### 3. On the TRX tablet (before a demo or rehearsal)

`pnpm station apk`, then `pnpm station apk-check <serial>` (installs, starts,
fails on a crash, screenshots); docs/station-android.md has the kiosk
install steps. On the tablet with the X990, the scale and the printer
cabled, play the diner through one card sale and one QR sale, and one
declined card then paid. Check the receipt's total against the terminal's
slip and the bill in the command center.

`pnpm station walk` signs in and out only; it does not walk a sale yet, so
step 3 is played by hand.

## Record

Until the recorder exists (docs/testing/record-replay.md), each recorded run
keeps the recipe's lines with their `--at` instants and the run's log:
`docs/verify/fixtures/bill-and-receipt/<name>/` (to move to
`features/bill-and-receipt/checks/fixtures/` with this file) holds `meta.json` (schema version, source, build
sha, station, trading mode, seed, the `--from` files read), `inputs.jsonl`
(one line per input: the command, read or seam line, its instant and what it
captures) and `expected.json` (what each step must show: event kinds, rows,
refusals, printed paper). `verify-<sha>.log` beside them is the full
verify run they came from, its first line the sha.

The recipe runner draws ids at random and takes no seed: ids are matched by
the order of the captures, never by value. No fixture holds a real phone,
email, name or card number; the card is `VISA **** 4242`.

Recorded so far (build 5f38ec8, 2026-12-16): the kiosk sale paid by card,
paid by QR, declined then paid, several bowls, the bill built, never charged
twice, the receipt number at payment, the first receipt with its cashback QR
and the first receipt with the cloud down. A run on the TRX tablet (step 3)
is recorded as `source: rehearsal` once the recorder wraps the station's
`execute` and effect adapters.

## Journeys this module proves

`features/bill-and-receipt/MAP.gen.md` lists each approved journey and the recipe that proves it, and
the ones with no recipe yet. The `station-order.*` journeys (start, takeaway,
member scan, bowl choices, buzzer, clips, idle, scale out of order, language,
receipt on request) belong to no feature by their id, so `pnpm features
check` cannot count a recipe of this module as their proof; the station's
own tests cover parts of them (`features/bill-and-receipt/station/tests/kiosk.test.ts`,
`packages/station/src/tests/kiosk.test.ts`).
