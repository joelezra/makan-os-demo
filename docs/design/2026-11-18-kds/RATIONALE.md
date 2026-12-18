# KDS at Kampong Mala: the shape

Status: sketch for review, 2026-11-18. Waits Joel's "yes KDS shape". Source of
truth for behaviour: fnb-pos `docs/spec/kds.md` (merged c82bb43d), K-numbers
below are its rules. Design: "design 5 - Order columns" (Joel 17 Nov, "that
is good"), dark by default.

## 1. The problem in one paragraph

A diner pays at kiosk u1 or u2. Within 3 seconds the kitchen tablet shows one
ticket: the buzzer number, dine in or takeaway, each bowl with its clip, then
drinks. The cook bumps each bowl and drink; the last bump serves the ticket,
the number goes to the Ready strip, and both kiosks free the buzzer and the
clips. If the tablet is gone for 30 seconds, the kiosk prints a paper slip and
keeps selling; when the tablet is back those orders show as a count, never as
live work. An agent can do and read everything a cook can, from `pos`.

## 2. Usage first

The lines a cook's taps become, and what an ambient agent reads. All decided on
the station, `--station kds-1`, actor `device` (display sign-in is off, K8).

```sh
# kiosk u1 hands a paid order to the kitchen (today: driven by hand; later: a reaction on `payment confirmed`)
pnpm pos kitchen-display send-order-to-kitchen --from order-12.json --station u1 --emulator
pnpm pos kitchen-display show kds-board --station kds-1 --emulator         # ticket 12 is open, bowls with clips
pnpm pos kitchen-display start-kds-ticket --ticket-id <orderId> --station kds-1 --emulator
pnpm pos kitchen-display bump-line --ticket-id <orderId> --part bowl --position 1 --station kds-1 --emulator
pnpm pos kitchen-display bump-kds-ticket --ticket-id <orderId> --station kds-1 --emulator   # "Mark all done"
pnpm pos kitchen-display take-back-bump --ticket-id <orderId> --station kds-1 --emulator
pnpm pos kitchen-display recall-kds-ticket --ticket-id <orderId> --station kds-1 --emulator # tap on the Ready strip
pnpm pos seam peer-transport arm peer-down --emulator                   # the tablet is gone
pnpm pos kitchen-display show kitchen-path --station u1 --emulator              # -> paper after 30 s
pnpm pos kitchen-display show kds-pulse --station kds-1 --emulator          # what an ambient agent watches
```

## 3. Two shapes, and the one chosen

### A. The KDS folds the raw sale path (the spec read literally)

The KDS ingests the kiosk stream and builds each ticket from `payment
confirmed`, `bill issued` (lines grouped by bowl), `clip assigned` and
`buzzer linked`, events owned by `tender`, `bill-and-receipt` and the token
register.

- The KDS depends on the bill-line schema of the money lane; every voucher or
  pricing change to `bill issued` is a KDS change.
- Amounts reach KDS code; "no amounts on a ticket" (rule 11) holds only by
  discipline.
- The paper slip (kiosk) and the ticket (KDS) are built by two code paths from
  the same raw events: they drift.
- Blocked on three features nobody has shaped yet (none of those events exists
  on main or on any open PR, checked 18 Nov).

### B. A kitchen handoff: `order sent to kitchen` (chosen)

The `kitchen-display` feature owns both ends. On the kiosk, the moment payment is
confirmed, kitchen records one `order sent to kitchen`: the kitchen's own copy of
the order, built from the bill, holding only what a ticket shows (K3, section
3). The KDS folds that one kind. The paper slip prints from the same event.

- One input kind, owned by the feature that reads it: a deep interface.
- No amount can reach the KDS: the payload has no money field to put one in.
- Ticket and slip come from one event, so they cannot disagree.
- Today the kiosk's pay flow (#207) is a demo with no `payment confirmed`; B
  lets the KDS be built and proven now, with `send order to kitchen` driven from the
  CLI on the emulator, and wired to the real moment later by a kiosk reaction
  on `payment confirmed` (one small PR once tender lands), with no change on
  the KDS.
- Cost: one event the spec's catalogue (section 9) does not list. It is the
  spec's "dispatch" moment (its words section) made a record. K1 still holds:
  only a confirmed payment sends an order to the kitchen.

Synthesis decision: B. It hides the sale path behind one kind, removes a
privacy rule that A holds by hand, and unblocks the build. Designed twice
inline; no arena fan-out was run (fan-outs need Joel's approval).

## 4. Feature `kitchen-display`

Section 11 supersedes parts of this section: `kds ticket passed threshold` and `record threshold passed` are dropped (no event per late order, Joel 18 Nov), the ticket state `served` is `ready`, the open list and Cook next live in `kitchen-queue`, and the pulse carries the pressure state instead of slow and late counts. `features/kitchen-display/MAP.gen.md` is the authority.

One feature, both stations (RATIONALE 2026-11-06 3.3 names it). Station
surface: the KDS board screen (kind `kds`). Every command `authority:
'station'`, `whenClosed: 'runs'` (B9: the KDS never refuses over the day).
Every station projection `trading: 'all'` (a working view).

### 4.1 Events

```ts
// kiosk stream (STATION_KIND traits: the kitchen's copy, not a sale record,
// so no money-rules version and no tax snapshot travel to the KDS)
'order sent to kitchen'       { orderId, callNumber: TokenNumber, dining: 'dine in' | 'takeaway',
                                placedAt: Instant, receiptNumber: ReceiptNumber,
                                bowls: [{ position: 1.., clip: TokenNumber, grams, soup: RecordId,
                                          spice: RecordId | null, addOns: [{ item: RecordId, count }],
                                          remarks: RecordId[] }],
                                drinks: [{ position: 1.., item: RecordId, count }] }
'order handled on paper'      { orderId }                                       // the slip printed (K15)
'kds outage started'          { since: Instant }                                // once per outage
'kds outage ended'            { since: Instant, until: Instant }

// KDS stream (STATION_KIND traits)
'kds ticket received'         { ticketId, kiosk: StationId, placedAt, receivedAt, restored: boolean }
'kds ticket started'          { ticketId }
'line bumped'                 { ticketId, unit: Unit }                          // Unit = { part: 'bowl' | 'drink', position }
'bump taken back'             { ticketId, unit: Unit }                          // design 5 Undo; not in spec 9
'kds ticket ready'            { ticketId, servedAt, first: boolean, alreadyServed: boolean }
'kds ticket recalled'         { ticketId, reopened: Unit[], order, deadline, units, priority }  // the queue takes the ticket back from this event alone
'kds ticket handled on paper' { ticketId, kiosk: StationId, wasLive: boolean, doneBefore: Unit[] }  // K16, K17
'kds ticket passed threshold' { ticketId, level: 'warn' | 'overdue', minutes }  // for agents; not in spec 9
'station link lost'           { kiosk: StationId, lastHeardAt }                 // K20 as a record; not in spec 9
'station link back'           { kiosk: StationId, lastHeardAt }

// cloud stream (OUTLET_KIND traits)
'kitchen settings set'        { settings, was }                                 // K22a
```

Item names are ids, never text (T02); the KDS shows them in its language from
its synced menu. `ticketId` is the order id at Kampong Mala (one department);
a department joins the key when a drink bar is first switched on.

### 4.2 Commands

| Command | Station | Issued by | Emits | Refusals |
|---|---|---|---|---|
| `send order to kitchen` | kiosk | the pay flow, later a reaction on `payment confirmed` | `order sent to kitchen` | `order already sent` (replay-safe) |
| `hand order to paper` | kiosk | reaction `paper when the KDS is gone` | `kds outage started` (first of an outage), `order handled on paper` | `unknown order`, `order already taken` |
| `end kds outage` | kiosk | reaction, on the first KDS event after an outage | `kds outage ended` | `no outage open` |
| `receive kds ticket` | KDS | reaction `receive sent orders` | `kds ticket received` | `unknown order`, `ticket already received` |
| `start kds ticket` | KDS | tap | `kds ticket started` | `unknown ticket`, `ticket not open`, `ticket already started` |
| `bump line` | KDS | tap Done | `kds ticket started` on the first, `line bumped`, and `kds ticket ready` on the last | `unknown ticket`, `ticket not open`, `no such bowl or drink`, `already done` |
| `bump kds ticket` | KDS | Mark all done | `kds ticket started` on the first, one `line bumped` per unit left, `kds ticket ready` | `unknown ticket`, `ticket not open` |
| `take back bump` | KDS | Undo | `bump taken back`, or `kds ticket recalled` when the bump taken back served it | `unknown ticket`, `no bump to take back` |
| `recall kds ticket` | KDS | Ready strip tap, history | `kds ticket recalled` | `unknown ticket`, `ticket not ready`, `business day closed for recall` |
| `close restored kds ticket` | KDS | "Already served" | `kds ticket ready` (alreadyServed) | `unknown ticket`, `ticket not open`, `ticket not restored` |
| `move kds ticket to paper` | KDS | reaction, on a held `order handled on paper` | `kds ticket handled on paper` | `ticket already on paper` |
| `record threshold passed` | KDS | reaction, on the clock | `kds ticket passed threshold` | `unknown ticket`, `ticket not open`, `threshold not passed`, `threshold already noted` |
| `record station link` | KDS | reaction, on the clock | `station link lost` / `station link back` | `link unchanged` |
| `set kitchen settings` | cloud | command center, later the tablet behind the staff PIN | `kitchen settings set` | `unknown outlet`, `overdue not after warn`, `settings unchanged` |

A tap and an agent issue the same command; an agent runs as its own actor
with its role, and the audit holds who (AX bar).

### 4.3 Projections (each named in MAP.gen.md and `checks/words.ts`)

| Projection | Station | Row | Who reads it |
|---|---|---|---|
| `kds-ticket` | KDS | one per KDS and ticket: the face (section 3 of the spec), state `open / served / paper`, each unit's done time, received, started, served, recalled, restored, clash flags | the board, `pos`, an agent drilling into one order |
| `kds-board` | KDS | one per station: open tickets in placed order, "Cook next", Ready strip (number, served at), problems (buzzer twice, clip twice, paper count, restored), each kiosk's last heard | the screen; the KDS reactions |
| `kds-pulse` | KDS | one per station: open count, oldest open placed at, slow and late counts now, bumps per 15 min today, last bump at, kiosks silent, paper orders and outages today, median wait of the last 30 min | an ambient agent noticing trouble without reading a screen |
| `kitchen-path` | kiosk | one per station: sent orders not yet received by the KDS, outage open or not, orders sent and paper orders today | the kiosk reactions, the staff panel |

"Slow and late counts now" are folds of `kds ticket passed threshold`, so the
pulse needs no clock to read, and the log says when each ticket went late.

### 4.4 Settings (`set kitchen settings`, projection `kitchen-settings`, K22a)

The command takes every field; an outlet that never saved runs
`DEFAULT_KITCHEN_SETTINGS` (values.ts holds the fields and their values). Edited in the command center first; the tablet edit
needs the staff PIN, which the station does not have yet.

## 5. The LAN flow

```
kiosk u1                                     KDS kds-1
pay confirmed -> send order to kitchen
  append `order sent to kitchen` (own stream)
  outbox -> peer transport --------------->  ingest into replica of u1
                                             fold into kitchen projections
                                             reaction: receive kds ticket -> `kds ticket received`
  ingest replica of kds-1  <---------------  outbox -> both kiosks
  kitchen path: order received, no paper
...
bump last unit -> `kds ticket ready`  ------->  u1, u2: token links drop (token register's fold)
```

The acknowledgement the kiosk waits on is the KDS's own `kds ticket received`
coming back over the LAN, a record in both logs, not a transport flag. A lost
acknowledgement (K17) is then the plain case: the slip prints, the KDS holds
both records, and `move kds ticket to paper` takes the live ticket off with the
"check items already started" notice.

Offline: the KDS needs no internet (K21). Restart (K18): projections rebuild
from the store; elapsed time runs from `placedAt`, so it counts through the
outage. Storage lost: the kiosks replay; an order placed before the KDS came
back is `restored: true`, older than the cutoff goes to history.

## 6. What the station runtime must gain (not KDS code)

Checked on main 18 Nov: the peer-transport seam is a port only, and the
executor folds only the station's own stream ("peers' replicas join here when
peer ingest lands", executor.ts:242). The KDS needs, in the offline-sync lane
(high risk, no-mistakes):

1. **Peer delivery**: the peer-transport emulator (scenarios connected,
   peer-down, lost-ack, slow) and the outbox delivering the own stream to each
   bound peer at the outlet, with a heartbeat batch every 5 s when idle.
2. **Peer ingest folded**: ingested peer events fold into the station's
   projections, and reactions run after an ingest.
3. **Reactions on the clock**: `owed` gets `now`, and the runtime asks it on a
   1 s tick, so "30 s with no kds ticket received" and "passed 6 minutes" are due
   from state, never from a timer someone must remember.
4. **Station effects**: printing the paper slip is a seam call after an
   append (`order handled on paper` -> printer), the station's half of a
   process. Needed only for the paper slice.

Plan: one runtime PR for 1 to 3, before the KDS logic PRs; 4 with the paper
slice. Seam device adapter for the LAN (Kotlin HTTP listener) with the
on-device slice.

## 7. Changes from design 5, with why

- **Start**: the first Done on a ticket also records `kds ticket started` when no
  one tapped the header, so queue and cook times are measured without a
  forced extra tap (K8, Q6).
- **Undo**: undoes the last bump of that ticket. If that bump served it, Undo
  is a recall that reopens only the undone unit; a recall from the Ready strip
  or history reopens every unit (K12). Standard KDS behaviour; the serve
  already freed the buzzer, and recall does not re-link it (K12).
- **Estimated wait** in the top bar: the median wait (paid to served) of
  tickets served in the last 30 minutes; a dash until 3 are served.
- **Cook next**: the first undone bowl of the oldest open ticket by placed
  time; a restored ticket never is "Cook next" until the kitchen decides it.
- **Problems strip** also lists restored tickets and a kiosk not heard from
  for over a minute (K18, K20).
- Sample soups and menu are replaced by KM's menu; spice shows only on the
  Kampong Mala Soup and Kampong Mala Stir-Fry; drinks on the same ticket.
- Malay and 中文 copy only from KDS's ChatGPT pass.

## 8. PRs, in order

1. Shape (this): journeys `kitchen-display.*` from spec section 11 in journeys.json,
   kitchen's commands, events, refusals, projections, settings, words; recipes
   `pending`; no decider logic. CI fails only F15.
2. Runtime: peer delivery, peer ingest folded, reactions on the clock.
3. `kitchen-display.ticket-on-payment`, `kitchen-display.late-ticket-keeps-wait`.
4. `kitchen-display.bump-serves`, `kitchen-display.recall`, `kitchen-display.buzzer-clash-flagged`, `kitchen-display.clip-per-bowl` (KDS side).
5. `kitchen-display.restart-keeps-tickets`.
6. `kitchen-display.paper-while-unreachable` (with station effects and the printer).
7. `kitchen-display.thresholds-setting`, `kitchen-display.language-setting`.
8. The board screen at 1280 x 800, dark, with its video.
9. `kitchen-display.wait-times` (cloud) and the kiosk reaction on `payment confirmed`, once tender lands.

`kitchen-display.drinks-routing` stays unproven: Kampong Mala has no drink bar.

## 9. Open, for KDS

1. Who shapes `payment confirmed` (tender), and when: the kiosk reaction in PR 9
   waits on it. Recommendation: B makes it non-blocking; ship the KDS on
   `send order to kitchen` now.
2. Runtime PR 2 sits in the offline-sync lane and touches every station.
   Recommendation: I build it, stacked on main, not on #216 or #219.

## 10. Names, as the shape PR landed them

The glossary gate (F07, CONTEXT.md's avoided terms) and the copied-fact gate
(F04) renamed the spec's words. `features/kitchen-display/MAP.gen.md` is the
authority from here; the tables above use its names.

- Feature `kitchen-display`, not `kitchen` (a common word F04 flags across
  the repo) nor `kds` (the station kind's name). Journeys
  `kitchen-display.*`, renamed from the spec's `kds.*`.
- "ticket" alone is avoided (Draw), so ticket names carry the glossary term
  "KDS ticket": `kds ticket received`, `kds ticket started`, `kds ticket
  recalled`, `kds ticket handled on paper`, `kds ticket passed threshold`.
- "served" is avoided (Order collected): the spec's `ticket served` is `kds
  ticket ready`, the moment the number goes to the Ready strip.
- "dispatch" is avoided (Kitchen path): `send order to kitchen`, event `order
  sent to kitchen`.
- "undo" (Recall), "clear" (Bump), "note" (Remark) and "kiosk" (Unattended
  station) are avoided: `take back bump`, `close restored kds ticket`,
  `record threshold passed`, `record station link`, `station link lost` and
  `station link back`.
- A body field named `from` collides with the CLI's `--from`: the kiosk is
  `kiosk`.

## 11. The kitchen queue (Joel, 18 Nov, via KDS)

The KDS decides the order of the work, so a cook makes what is next and
never chooses between orders. Added after the first review of this shape.

### 11.1 The rule

- **Departments.** An outlet's kitchen has departments, each with the cooks
  working there at once and a default cook time; each menu item names its
  department and may name its own cook time. Kampong Mala: Soup 2 cooks
  (bowl 4 min), Stir-fry 2 (5 min), Drinks 1 (1 min). One department takes
  any item no department names, so a paid order is never lost to a missing
  mapping (the board flags it). Still one kitchen ticket and one pickup.
  CONTEXT.md's word for this is Department ("kitchen station" is avoided).
  An outlet that has set no department runs `DEFAULT_KITCHEN_DEPARTMENTS`
  (values.ts), the way unsaved settings run `DEFAULT_KITCHEN_SETTINGS`: one
  department, Kitchen, 1 cook, 4 min, taking every item. The first department
  a manager sets replaces it, so it must take unnamed items. Exactly one
  department takes them: giving the role to a department takes it from the
  one that held it (`set kitchen department` emits both rows).
- **Deadline.** placed time + the order's target: the outlet sets one per
  order type (dine in 8 min, takeaway 7 min by default, Joel's prototype call
  of 18 Nov), and a department may set its own per order type (a wok takeaway
  needs 9). The order takes the longest target among its departments, so its
  items still finish together (`placeOrder`, queue.ts; kds.md K25).
- **Start-by, per item.** deadline - the item's own cook time. An order's
  items finish together: a 1-minute tea is fired at deadline - 1 min, not
  when the soup starts (standard KDS fire timing).
- **Queue, per department and for the order columns.** Started orders first,
  by when they started, and they never move; then prioritised orders, by when
  the manager set it; then by start-by, ties by placed time. A late order
  keeps its deadline, so it only rises: nothing starves. Each department's
  first N open items (N = its cooks) are Cook now. Design 5's columns, left
  to right, are the order queue; "Cook next" is its head.
- **Stability.** The queue is a projection: it changes only when an event
  lands (a new order, a bump, a take-back, a recall, a priority, or a
  `kitchen department set` reaching the KDS from the cloud, which changes
  the cooks), never on the clock. The cloud kinds reach the queue through
  one take step, so it stays kept (folded once per event), never rebuilt
  from the whole stream: `kds-kitchen-setup` folds only `kitchen department
  set` and `kitchen settings set`, and the `take kitchen setup` reaction
  records `kitchen setup taken` once per change, which kitchen-queue folds.
  Items already on the board keep the cook
  times they arrived with (`kds ticket received` carries each unit's
  department, cook time and start-by). The screen animates any move.
- **Priority.** `prioritise order` and `unprioritise order` are a manager's
  commands from the command center (cloud), with a reason picked from
  `PRIORITY_REASONS` (values.ts: Remake after a complaint,
  Waited too long, Large group, Rider waiting, Other with a short note;
  K27, fnb-pos #93 and Joel's answers of 18 Nov); `order-priorities` is the cloud's record of each, with
  the reason, who and when, and refuses a second priority or taking off one
  that is not there. Both kinds go down to the stations, and a KDS answers
  each with `apply priority` (the business-day order pattern: the cloud
  records the order, the station records what it did), issued by the
  `apply priorities` reaction from `kds-priorities` (the orders this KDS
  holds and has not answered), so `kds ticket prioritised` names the manager
  and the time on the KDS's own stream. The order goes first behind orders
  already on the burner, which keep their place. A priority for an order not
  yet on the KDS is answered `held: true`: the queue row holds it and applies
  it when the order arrives (`kds ticket received` carries it, so the ticket
  says Priority with who and when from the start); one for an order already
  ready or on paper is refused (`ticket not open`), and the manager's order
  stays in the cloud's log.
- **Pressure, one signal.** No event per late order (Joel). The queue row
  forecasts, as of its last event: each order's predicted ready time
  (each department's cooks take its queue in order), slack and predicted
  miss; each department's waiting cook time and load (waiting cook time
  against cooks x the 15-minute window); the share of open orders
  predicted to miss; orders in and bumps out per minute over the last 15
  minutes, and the whole kitchen's waiting cook time and load. The tick
  ages that forecast by now minus its last event (nothing was done in the
  gap, so every predicted ready time moves by it), so a kitchen that stops
  bumping still comes under pressure. A reaction on the 1 s tick records
  `kitchen under pressure` when the share reaches the setting (default
  20%, at least 2% so an eased setting fits below it), naming the
  bottleneck department, its waiting minutes and cooks, and the whole
  kitchen's waiting minutes and cooks, and `kitchen pressure eased` when
  it holds below the eased setting (default 10%, at least 1%, since no
  share is below 0%); either state holds at least 3 minutes before it may
  change (hysteresis and hold, so it never flaps). Two prototype calls
  (fnb-pos #93 K28) narrow it: an order counts as late only when predicted
  ready more than the grace past its deadline (`lateGraceMinutes`, default
  1), and the kitchen is under pressure only with at least
  `pressureMinOpenOrders` open (default 5); below that an open pressure
  eases. The reaction is `record pressure` (`pressureDue`, pressure.ts, the
  queue re-viewed as of now); kitchen-queue holds the rule from `kitchen
  setup taken` (the outlet's `kitchen settings set`, taken as above) and its
  own pressure events for the state, so it reads one row. Joel's answers of 18 Nov add a second level: the levels are
  normal, under pressure and critical (`PRESSURE_LEVELS`; "warn" is the
  ticket colour, K22), critical at `criticalPercent` (40%, twice the
  pressure share) and back to under pressure below `criticalEasedPercent`
  (30%). `kitchen under pressure` carries the level it rose to,
  `kitchen pressure eased` the level it eased to. `kitchen-pressure-business-day`
  (one row per KDS and business day) is the command center's green,
  yellow and red day strip (K35).
- **Data for service pace later.** `kds ticket ready` carries `readyAt`, when
  the buzzer is due; `line bumped` carries the department and `cookNowSince`,
  so an item's actual cook time is the gap to its bump and cook times can be
  learned. Pickup gets its event when `order collected` exists (off at
  Kampong Mala). Pausing items and quoting the wait at the kiosk are a later
  feature.
- **One screen or one per department.** Open with Joel. Every KDS holds the
  whole queue; a department filter (All, Soup, Stir-fry, Drinks) on the
  board shows one department's items in its own order, so both set-ups work
  with no change to the queue (several KDSes at one outlet first need the
  runtime change in section 13).

### 11.2 Worked example (the `queue-order` and `priority-override` recipes)

| Order | Type | Placed | Deadline | Items (start-by) |
| --- | --- | --- | --- | --- |
| A | dine in | 12:00:00 | 12:08:00 | soup 4 min (12:04), tea 1 min (12:07) |
| B | takeaway | 12:00:30 | 12:05:30 | stir-fry 5 min (12:00:30), tea 1 min (12:04:30) |
| C | takeaway | 12:01:00 | 12:06:00 | soup 4 min (12:02) |

- Order columns: B, C, A. B was placed after A and starts first.
- Soup (2 cooks): C, A, both Cook now. Stir-fry (2): B, Cook now.
  Drinks (1): B's tea (12:04:30) Cook now, then A's tea (12:07), each
  finishing with its bowl.
- 12:02, the cook starts A. 12:02:30, takeaway D arrives with soup
  start-by 12:03:30, earlier than A's 12:04: the columns are A, B, C, D,
  because A has started and never moves.
- With B, C, A queued, the manager prioritises A at 12:01:30 ("Grab rider
  waiting"): the columns are A, B, C and A says Priority. Taken off at 12:03,
  A goes back to third.
- Rush (the `kitchen-pressure` recipe): twelve dine-in soups in two minutes
  are 48 cook minutes for 2 soup cooks, 24 minutes of work against 8-minute
  targets. The miss share passes 20% and the KDS records one `kitchen under
  pressure`: soup, 48 min of work, 2 cooks, about 6 orders in a minute
  against 0 bumps. It records one `kitchen pressure eased` once the queue
  holds clear for 3 minutes.

### 11.3 Open, for KDS

- Warn and overdue (SLOW at 6, LATE at 10, design 5) stay as the screen's
  words beside the targets. Recommendation: keep both for now (spec K22,
  Joel's thresholds answer), and revisit making SLOW mean "predicted to
  miss" and LATE mean "past its deadline" once the queue runs at the outlet.

## 12. Views from configuration (Joel, 18 Nov, via KDS)

From photos of another restaurant's KDS: views come from command-center
configuration, never code. A menu item names its department (section 11), a
department is a view, and adding either needs no code.

- `set kds view` (manager, cloud): a KDS of the outlet boots into the whole
  order (design 5's columns) or one department. Recorded with who and when
  (`kds view set`, projection `kds-views`, one row per outlet and station).
  A KDS with none for its current outlet shows the whole order; a cook may
  still switch the filter on the device.
- Department view: `kitchen-queue`'s department queue in its own order, each
  place naming its item, Cook now, its estimate (`cookSeconds`) and
  `cookNowSince` for the elapsed time, and Done (`bump line`).
- All-day count per department (`allDay`): how many of each item its open
  units still need across orders, as bowl, add-on or drink, summing each
  line's `count` (a bowl with two fish balls counts 2), so a cook can batch
  ("Kampong Mala Soup x4"). An add-on counts under its bowl's department:
  the cook making the bowl adds it. A fold, no new event.
- Order-type tabs with live counts (`openByDining`): All, Dine in,
  Takeaway; Delivery joins when that channel exists.
- No cooking-robot strip: Kampong Mala has none; a department's cook lanes
  (its first N items Cook now) cover it.

## 13. Several KDSes at one outlet (18 Nov)

Joel wants a screen per kitchen team (soup, stir-fry, drinks) from the
command center's config, and K30 assigns a view per KDS device, so an outlet
runs several KDSes. Each holds the whole queue and takes every order.

A projection that reads peers is the folding station's own view: the runtime
hands `keyOf` and `apply` the station that folds (`at.station`), and the one
routing rule (`rowKeyOf`) folds such a projection only where a station folds
it, never in the cloud. So:

- `kds-board` is one row per KDS: it takes the kiosks' orders, and its own
  `kds ticket received` drains them; another KDS's events never touch it.
- `kitchen-path` is one row per kiosk: its own sends, and every KDS's answer
  naming it.
- `kds-ticket` is keyed by the KDS and the ticket, so the cloud keeps one row
  per KDS for the same order.

A first slice keyed the board by outlet and supported one KDS only; this
replaces that.

### 13.1 The pass and team screens (K10, fnb-pos #93; KDS "pass ok")

A team screen is a KDS given one department; the pass is the KDS given the
whole order while the outlet has a team screen (`outlet-kds-views`, one row
per outlet). The standard expo pattern:

- Bumps are shared. Each `line bumped` names the KDS it was pressed on
  (`bumpedOn`, `bumpedAt`). `kds-peer-work` (reads peers) holds, per KDS,
  the bumps and readies other KDSes made on its open tickets, and the
  `take peer work` reaction records each on its own ticket (`take peer
  bump`, `take peer ready`). Each KDS keeps its own stream and rows, so a
  rebuild gives the same rows; a bump taken from another KDS is never
  passed on (only one pressed on that KDS is), so nothing echoes.
- Who makes the order ready (`servesNow`, decider.ts), so the buzzer rings
  once: the serve action (`bump kds ticket`, the pass's Serve) always does.
  While the outlet has a pass, a team's last bump never does, and the pass
  serves by its own bump or Serve, never on a team's bump arriving. With no
  pass, the KDS whose bump came last (by time, then station) serves, so two
  screens finishing during a LAN split agree on one once the link is back.
- Another KDS's ready closes the ticket as `alreadyServed: true`
  (`readyOn` names the KDS that made it ready): nothing on that KDS's Ready
  strip, so 12 shows and buzzes once, on the pass.
- LAN split: the pass serves by hand (Serve bumps what it has not seen).
  When the link returns the team takes the pass's bumps and ready; the
  team's own bumps find the pass's ticket ready and change nothing.

Recipes: `two kitchen displays` (team bumps, pass serves, team closes) and
`pass through a LAN split`.

## 14. Paper while the KDS is unreachable (K15-K17, 19 Nov)

`order sent to kitchen` carries `paperDueAt` (send time plus the outlet's
`paperAfterSeconds`), so the kiosk knows when paper is due without reading the
cloud's settings from a peer-reading projection. Once that time has passed
with no KDS answer, the kiosk's `hand unanswered orders to paper` reaction
records `order handled on paper` (carrying the order, so the slip prints from
the event alone) and, once, `kds outage started`. The printing is a station
effect (`print kitchen slip`, the station effects slice), which settles with
`record kitchen slip printed` or `record kitchen slip not printed` (staff
write it by hand). When the link is back, each KDS's `count paper orders`
reaction records `kds ticket handled on paper`: on the paper count, never
live, and a live ticket leaves the board. The kiosk ends its outage once a
KDS answers after it began (`end outage once heard`).

## 15. Snacks (Joel, 29 Nov, at Kampong Mala; fnb-pos kds.md K36; makan-os shape addendum 18)

A snack is an item in its own right, like a drink, never under a bowl. The
bill already holds every add-on and drink as an order line with no bowl; only
the kitchen handoff put add-ons on the last bowl added (`orders-due`). So the
kitchen copies the bill:

- `KitchenOrder` gains `snacks` beside `drinks`: every order line that is not
  a drink. The menu keeps its 'add-on' section; the kitchen routes a snack by
  its item's department (`set item cooking`), else to the department that
  takes unnamed items, exactly like a drink.
- `Unit.part` gains `snack`; all-day gains role `snack`. A snack is bumped,
  queued, counted and marked Can't make it like a drink, and the last unit
  done makes the order ready, so the buzzer waits for the snacks.
- The five events that carry a `KitchenOrder` (`order sent to kitchen`,
  `order handled on paper`, `kds ticket received`, `kds ticket recalled`,
  `kds ticket handled on paper`) are version 2, with a pure upcast from 1 that
  adds `snacks: []`. No schema default, so replay shows the switch. An order
  taken before keeps its add-ons on its bowls; new orders send `addOns: []`.
- A snack card and a drink card show the buzzer and every clip of the order.
