# Verify: kitchen-display

## Role
- **Kitchen crew** at a KDS tablet (Xiaomi, 1280 x 800 landscape, kind `kds`): see each paid order as one ticket, cook it in the order the board gives, tap Done on each bowl, snack and drink, mark an item sold out.
- **The expeditor** at the whole-order screen (the pass): serve the order, buzz the number on the Ready strip, recall a ticket served by mistake.
- **The outlet manager** in the command center: kitchen settings (targets per order type, departments, views, slow and late minutes, language), priorities, and the day's kitchen times per hour.

## Working means
- Every paid order reaches the KDS once, within 3 seconds, as one ticket, from either door:
  - **kiosk**: buzzer number, dine in or takeaway, each bowl with its clip, weight, soup and spice (only where the soup has one), then snacks, then drinks; no amounts;
  - **online**: the W call number, online pickup or delivery and its ready-by time, each bowl with its ingredients, no clip and no receipt number; it comes from the cloud, never through a kiosk or a paper slip.
- A ticket's age runs from **payment**, never from when it arrived (after a LAN drop, a kiosk restart or a KDS restart it still reads the time since payment).
- The last Done serves the order: its number shows on the Ready strip and the kiosks free its buzzer and clips. A second Done on the same line is refused, never counted twice.
- The queue orders work by deadline (placed time plus the order type's target, less each item's cook time); a started order never moves.
- Never: a paid order missing from the board, an order cooked twice, a draft or an unpaid order on the board, an amount on a ticket.
- The figures behind the Kitchen headline come out of these events: time from paid to served (median and 90th percentile per hour), late tickets, remakes; see `kitchen-display.wait-times`.

## Steps

### 1. From the terminal (every recipe, the emulator)
`pnpm pos kitchen-display verify`. On integration at 5f38ec81 it printed: 2 checks passed; recipes 24 passed, 0 failed, 0 pending. The ones that carry the 20 Dec rehearsal:

| What | Recipe (features/kitchen-display/checks/recipes.ts) | Journey |
|---|---|---|
| Kiosk ticket arrives | `ticketOnPayment` | `kitchen-display.ticket-on-payment` |
| Online ticket arrives | `onlineOrderOnBoard` | `kitchen-display.online-order-on-board` (proposed, not yet approved) |
| Bumps serve it | `bumpServes`, `recall` | `kitchen-display.bump-serves`, `kitchen-display.recall` |
| Ages from payment | `lateTicketKeepsWait`, `restartKeepsTickets` | `kitchen-display.late-ticket-keeps-wait`, `kitchen-display.restart-keeps-tickets` |
| KDS down | `paperWhileUnreachable` | `kitchen-display.paper-while-unreachable` |
| Order of work | `queueOrder` | `kitchen-display.queue-order` |

### 2. The board in a laptop browser (as the crew)
1. `pnpm station:web`, then the address Expo prints; open the demo shop's KDS kds-1 (whole order) and kds-2 (the soup team).
2. In the demo panel, "A diner pays at kiosk u1": pay "Dine in: two soups and a tea", then "Takeaway: Mala Stir-Fry". Both show within 3 s as columns, the takeaway first once its deadline is earlier.
3. Tap Start, then Done twice (the second tap within 1 s) on each line. The last Done moves the number to the Ready strip.
4. Tap the number on the Ready strip: the ticket comes back open (recall). Done again serves it.
5. Sold out: tap an item, it reads Sold out; mark it available from the command center and the sheet reads On sale after the next sync (issue 703, `station/tests/sold-out.test.ts`).
6. "Same buzzer as the last order": both tickets are flagged, both can be served.

### 3. On the TRX tablets (the 20 Dec rehearsal)
With the kiosks, the KDS and the router on the shop LAN, and the ordering site live on its test outlet:
1. Pay one dine-in and one takeaway order on each kiosk (by card on the terminal and by QR); pay one pickup order on the ordering site from a phone.
2. On the KDS, for each: the ticket shows within 3 s, its age starts from the payment time printed on the receipt (or the online order's paid time), and the online one shows its W number and ready-by time.
3. Bump every line of each; check the Ready strip and that both kiosks free the buzzer.
4. Pull the KDS's Wi-Fi for 40 s while a kiosk pays: the kiosk prints a paper slip; reconnect, the order shows as a paper count, not a live ticket.
5. Restart the KDS app with tickets open: the same tickets come back with their bumps and ages.
6. In the command center, read the day's kitchen times per hour: every order above counts, the paper one apart.

## Record
- Until the recorder exists (`.claude/skills/record-replay/SKILL.md`), keep with each log: the recipe lines run, their `--at` instants (the recipes pin 2026-11-18 and 2026-12-08, Asia/Kuala_Lumpur), and the seed. The CLI recipes need no seed; the board in the browser does not yet replay, because its timers read `Date.now()` (issue 716 asks for a station-clock hook). Demo order ids are deterministic since PR 715.
- For the rehearsal, note per order: the door (kiosk u1, u2, online), the payment time, the ticket's arrival time on the KDS, each Done and the serve time. That run is the first real rush to record as a fixture under `features/kitchen-display/checks/fixtures/` once the recorder lands.
