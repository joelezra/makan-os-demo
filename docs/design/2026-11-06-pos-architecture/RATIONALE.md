# POS code shape: stations in makan-os

Design note, 2026-11-06. Item `pos-architecture` (POS chief). Approved by
Joel on 2026-11-06 (c09be26), with his answers to the open questions folded
in (section 7). What exists is in each feature's MAP.gen.md and packages/station; this file holds the reasons. The type sketch is real code at the
paths it will keep, types and signatures only (`declare function`, no bodies):
- `packages/contracts/src/kit/station.ts`: trading mode, command authority,
  station context, station kinds, the adapter check, settings;
- `packages/contracts/src/client.ts`: `defineScreens` and `STATION_KINDS`
  (the one list of kinds);
- `packages/contracts/src/tests/station.type-test.ts`: T09 holds on a good
  manifest and fails on a crossed one;
- seven seam ports under `seams/*/port/`, with no emulator and no adapter yet.

High-risk lane: offline sync, payments, the audit trail and the test/live
split. Those parts are marked **[risk]**. Joel reviews the diff of each one
before it merges.

Sources:
- fnb-pos branch `origin/fm/km-member-page-journeys`: ADRs 0002, 0005, 0006,
  0007, 0011 and 0012 (old drafts; the 2026-11-06 amendments are applied
  below), `docs/spec/mvp.md` lines 246-2097 and `CONTEXT.md`.
- `research/pos-plan-2026-11-05/DESIGN-INPUTS.md`, which holds Joel's rulings
  from 5-6 Nov.
- makan-os main `d1e1679`: `packages/contracts` (envelope, kit), `features/organisation`
  (outlets, `bind station`, `stationPass`), `seams/one-time-code`,
  `packages/cli/src/targets/emulator.ts`, `packages/cloud/src/http/ingest.ts`.

Words follow CONTEXT.md. "Kiosk" is an avoided term (CONTEXT.md:37), so the
code says **unattended station** and this note does too, except when it quotes
Joel. The buzzer is the **order identity token**, and the list each station
keeps of buzzers in use is the **token register**.

## 1. Problem

1. POS code must have a home that an agent finds from one file. Today a
   feature folder holds a domain, checks, cloud code and command-center pages.
   It has no place for station screens, and no shell runs a decider on a station.
2. Each unattended station is its own authority, with no local server (ADR
   0006). The same decider must run in the cloud (CRM) and on an Android
   station (a bill), and the CLI must run it on a laptop with no station
   attached.
3. Hardware varies by device and must never be named in feature code: scale,
   scanner, printer, card terminal, QR payment, the shop LAN, and the
   station's own event store.
4. Test vs live must be configuration only. A device bound to a test outlet
   takes real taps and real weights. Its sales never reach reports, points,
   e-invoice or the landlord feed, and they can be wiped.
5. Constraints that already hold in makan-os:
   - the envelope already has `stationRaised`, `salePath` and `money` traits;
   - `StreamId` is the station id;
   - the ingest route exists, waiting for device binding;
   - `organisation` already binds stations to outlets and holds the `reportingHour`;
   - the CLI reserves `--station <id>` and the `station` target kind.

## 2. Usage (an agent's view)

An agent learns a POS feature the same way it learns CRM today:

```
open features/bill-and-receipt/MAP.gen.md     # commands, events, screens, seams, recipes
```

It drives the whole shop from the terminal, with no device:

```
pnpm pos organisation set-outlet --name "KM Test" --mode test ...   # a test outlet
pnpm pos organisation bind-station --station-id u1 --kind unattended --outlet <id> ...
pnpm pos bill-and-receipt start-draft --station u1 --as customer
pnpm pos bill-and-receipt lock-weight --station u1 --as customer        # reads the scale emulator
pnpm pos seam arm scale unstable                                        # drill: no stable weight
pnpm pos tender charge-card --station u1 --as customer
pnpm pos seam arm peer-transport peer-down                              # the KDS is gone
pnpm pos kitchen show kitchen-path --station u1                         # -> paper after 30 s
pnpm pos business-day show business-day --station u1 --at 2026-11-07T00:00:00+08:00
```

The emulator target holds the cloud and every bound station in one process.
Stations reach each other through the peer-transport emulator and reach the
cloud through the ingest route, both on loopback. `--station` picks the
station that issues the command; `--at` moves every clock. A recipe is a list
of these lines, so the same lines prove a journey in CI.

A feature's station screens sit next to its domain, as CRM's pages do:

```ts
// features/bill-and-receipt/domain/values.ts
export const screens = defineScreens({
  weigh: { kinds: ['unattended'], intent: 'The customer puts the bowl on the scale and sees the price.' },
  checkout: { kinds: ['unattended'], intent: 'Member, vouchers, then pay.' },
});

// features/bill-and-receipt/station/index.ts
export const station = bindScreens(routesOf(feature), { weigh: WeighScreen, checkout: CheckoutScreen });
```

A station kind composes features and states the seams it needs (ADR 0007):

```ts
// packages/station/src/kinds/unattended.ts
export const unattended = defineStationKind({
  kind: 'unattended',
  intent: 'A self-serve station: weigh, order, pay, buzzer.',
  seams: ['scale', 'scanner', 'printer', 'card terminal', 'qr payment', 'peer transport', 'station event store'],
  actorKinds: ['customer', 'member', 'staff', 'device'],
});
```

## 3. Shape

### 3.1 One domain, two runtimes

A command declares where it is decided: `authority: 'station' | 'cloud'`.
Today every command is `cloud` (the default, so CRM is unchanged).
- A `station` command is decided on the station that issues it, against that
  station's own event store. It emits only `stationRaised` kinds, which the
  type sketch enforces (`StationEmits`, proposed rule T09).
- A `cloud` command emits none of those kinds.

One decider kit serves both runtimes, so `pos <f> verify` exercises station
logic with no device.

The station runtime stamps every station-raised event with the
`StationContext`: station id, outlet id, business day and trading mode, read
from its binding and its open business day. A decider never spells these
fields. The executor adds them, the way the cloud executor adds ids and the
actor today. This keeps one owner per fact (red flag: split ownership).

Station-to-station and station-to-cloud traffic is the event log only (ADR
0012). A station appends to its own stream, and one outbox delivers that stream
to the cloud and to each peer, each delivery with its own cursor. Peers ingest
into read-only replicas of the other streams. The KDS and the other unattended
station react to what they receive with their own commands (ADR 0005). Nothing
makes a synchronous LAN call (Joel R2). **[risk]**

### 3.2 Layout: a `station` surface for features, a `device` surface for seams

`tools/features/layout.json` gains two surfaces:

| Root | Surface | Compiled by | May import | Composed into |
|---|---|---|---|---|
| features | `station` | `packages/station/tsconfig.json` | `domain` | `packages/station/src/features.gen.ts` (`station`, type `FeatureStation`) |
| seams | `device` | `packages/station/tsconfig.json` | `port` | `packages/station/src/seams.gen.ts` (`device`, type `AnySeamAdapters`) |

Each surface has its own adapters:
- `adapters` stays the cloud's adapters, as now.
- `device` holds a seam's adapters that run on a station (GHL ECR, iMin
  scanner broadcast, ESC/POS printer, SQLite store, LAN listener). Each one
  calls the Kotlin module of `packages/hardware-android`.

A seam with only an emulator and a device adapter still has two adapters (the
seam rule holds).

Packages (per `packages/SLOTS.md`):
- `packages/station`: the React Native app (Expo, Android, Hermes):
  - its kit, `@makan/station/kit`: the only importer of react-native UI
    primitives, as the command-center kit is for radix;
  - the station runtime: executor, outbox, peer ingest, schedules;
  - the kinds: `unattended` and `kds`;
  - its generated compositions.
- `packages/hardware-android`: Kotlin modules for scale serial, printer, the
  scanner broadcast `com.imin.scanner.api.RESULT_ACTION`, the LAN HTTP
  listener and lock task. Device adapters reach it only through its JS module.

New boundary rules (each with a probe, as every rule has):
- **R25**: station code (`packages/station`, `features/*/station`) imports
  nothing from the cloud package (the R08 rule for stations).
- **R26**: only `packages/station/src/kit` imports `react-native` UI primitives;
  a screen composes the kit (the E07 rule for stations).
- **R27**: only device adapters import `packages/hardware-android`.
- **T09**: a `station` command emits only `stationRaised` kinds; a `cloud`
  command emits none.
- **T10**: `bindScreens` binds a screen to every screen of the values entry,
  and to no other (the T08 rule for stations).
- **F16**: on a live outlet every seam runs a real adapter in its live mode
  (see 3.4). A test proves it, and the station refuses to open sales when it
  does not hold.

### 3.3 Features (the shared core of ADR 0007, KM scope)

The names follow ADR 0007's shared core. Event names come from mvp.md:254-273
where the spec has them. Each feature lands in its own shape PR (R-020)
before any logic.

| Feature | Owns | Authority | Station screens | Seams |
|---|---|---|---|---|
| `menu-catalogue` | items, bases, tariffs (sen per 100 g), sold out | cloud (named so because F04 flags the common word `menu`) | menu screen (unattended) | - |
| `bill-and-receipt` | draft, weight lock, member attach, vouchers at checkout, `bill issued`, receipt number, receipt | station | weigh, order, checkout, receipt | scale, scanner, printer |
| `money-engine` | money rules (tax class, service charge, bill rounding); the pure pricing function | none (a declared library, `library: true`, behind its values entry; named so because F04 flags the common word `money`) | - | - |
| `tender` | tender attempt, card, QR, park, abandon, void | station (QR intent: cloud) | pay | card terminal, qr payment |
| `refund` | manager refunds, audited (from the command center at a cashierless outlet, mvp.md:1128) | cloud | - | card terminal (reverse) |
| `kitchen` | KDS ticket states, kitchen path, paper slip, "handled on paper" | station | KDS board (kds), out-of-order notice (unattended) | printer, peer transport |
| `token-register` | buzzer reserved, released, stale after about 2 h, clash warning | station | buzzer entry (unattended) | peer transport |
| `business-day` | day opened, closed by a manager, closed at the auto-close time | station + cloud (manual close) | closed screen | - |
| `station-health` | faults raised and cleared (KDS, printer, scale, terminal, internet), outage start and end | station | staff panel | every hardware seam (probe) |

`organisation` keeps binding, and gains the outlet's trading mode and the
station kind (3.4). CRM stays CRM's. `bill-and-receipt` calls CRM through
commands it issues to the cloud (identify member, hold and redeem voucher),
never through CRM's code.

### 3.4 Test vs live by configuration **[risk]**

There is one fact, the outlet's **trading mode**, `live | test`. It is set when
the outlet is added and is then fixed, as an outlet's country is. A test outlet
never turns live with test sales inside it. To give someone a test account,
bind a device to a test outlet. No code changes.

- **Every event shows it.** `OutletFields` gains `trading: TradingStamp`, so
  every outlet-scoped event carries it in its envelope: `{ mode: 'live' }`,
  or `{ mode: 'test', epoch }` with the outlet's current **test epoch** (3.4,
  Wipe). The station runtime stamps it from the binding. A reader sees it in
  the JSON, and it outlives a rename or a rebinding.
- **One filter, in the runtime.**
  - Projections and processes see only live events, unless they declare
    `trading: 'all'`. Then they also see the test events of the outlet's
    current test epoch, and never those of an epoch a wipe closed.
  - The station's own working views (KDS board, token register, kitchen path)
    and a "test sales" view declare `all`.
  - Reports, points, visits, e-invoice, the landlord feed and AutoCount
    declare nothing, so test sales never reach them.
  - Each new consumer is safe by default. This rule is in the type sketch on
    `Trading`, `ReadsTrading` and `seesTrading`.
- **Vouchers at a test outlet apply without being spent** (Joel Q3). The test
  checkout runs end to end and prices the voucher as a discount before tax,
  but the member keeps the voucher. CRM decides a redemption from a test
  station as applied and not spent; CRM's shape PR owns how its events say so.
- **Adapters.** Each station has an adapter choice per seam. It is a station
  setting a manager sets, the station-side counterpart of `ONE_TIME_CODE=sms`.
  - Live outlet: real adapters only, each in its live mode. The station
    checks this at start and at every settings change. When the check fails,
    the station shows what is wrong and opens no sales (F16).
  - Test outlet: any mix, for example the real scale with the emulator card
    terminal, or the GHL terminal in its test mode.
  - `pays: true` on the card terminal and QR seams marks the seams where a
    wrong adapter costs money. A live outlet refuses `set station adapters`
    when it would put an emulator on one of them.
- **On screen and on paper.**
  - The station kit's root frame shows a test band on every screen of a test
    outlet. No screen can opt out, because the band is in the frame and not
    in the screens.
    - 2026-11-15 (Joel, "B Nothing"): a station on a test outlet now carries
      no test band or other test mark; R26 in tools/boundaries/rules.ts holds
      the current rule.
  - The command center shows the same band on a test outlet's pages.
  - Receipts and kitchen slips print "TEST - NOT A RECEIPT".
- **Wipe never deletes** (Joel Q4, Q5). `wipe test outlet` may be issued by
  any manager and is refused for a live outlet.
  - It records one `test outlet wiped` marker, with the epoch it closes and
    the new one, and bumps the outlet's test epoch. The new epoch reaches each
    bound station with its binding, like any configuration.
  - Every event the cloud holds stays in the log, as ADR 0005 requires. The
    runtime filter hides the closed epoch's test events from every view, the
    test-sales view included.
  - Stations keep their streams and their sequences: nothing restarts, so the
    ingest contiguity rule and the store's unique (stream, sequence) hold as
    they are.
  - A station may clear its local copy of a closed epoch's test events only
    at or below its floor (`floor` and `forget` on the station event store).
    The floor is the highest sequence of its stream it MAY forget: the lowest
    of the cloud's cursor and the cursor of every linked peer still within
    peer retention (a station setting, default 7 days). The store computes it
    from its own persisted cursors, so it survives a restart. It never clears
    an event the cloud or a peer within retention has not acknowledged, so a
    peer that was down during the wipe still gets every event after its cursor
    from the station.
  - What the station HAS forgotten is a separate fact (`forgotten` on the
    store): the highest sequence of an event `forget` actually dropped,
    never the floor it ran under, so every event above it is still held. It
    is persisted by `forget`, only goes up (a `forget` that drops nothing
    leaves it as is), and is 0 at a live outlet, where `forget` never runs.
    The outbox reads it when it builds each peer batch and sends it with the
    batch; it never sends the floor.
  - Only a peer whose data is actually gone restarts. A peer answers `below
    floor` only when its cursor is less than the batch's `forgotten`, so the
    station can no longer fill the gap. It then restarts its replica of that
    stream at the station's current epoch from its own state (a KDS needs only
    open tickets; paper mode covered the outage), and the outbox advances that
    peer's cursor to `forgotten` and delivers after it. In every other case,
    within retention or past it, the station still holds the events and the
    normal station-to-peer outbox fills the gap. Peer retention only lets a
    dead peer stop pinning storage. There is no cloud-to-peer read path.
  - Required tests for the build, all points for Joel's PR review (high-risk,
    offline sync):
    - a peer down 3 h returns and catches up 31..50 from the station with no
      gap, after the cloud acknowledged 1..50 and the station forgot what it
      could;
    - a peer whose cursor is below what the station actually forgot is
      answered `below floor` and restarts at the new epoch;
    - a live-outlet peer off past retention (8 days) still catches up from the
      station with no gap, since nothing was forgotten.

### 3.5 Settings flow down as one versioned document per outlet

Each feature declares its own settings with defaults (`defineSettings`). The
station runtime merges them into the outlet's settings document (ADR 0012:
versioned, polled when idle, applied at a safe point, never mid-order). There
is one list per feature and no hand-synced list (red flag). The settings this
brief names:

| Feature | Setting | Default |
|---|---|---|
| business-day | auto-close time (outlet time) | 00:00 (Joel 2026-11-06) |
| kitchen | paper-slip switch after failed retries | 30 s |
| token-register | a reservation is stale after | 2 h |
| bill-and-receipt | draft idle timeout | 3 min (mvp.md:366) |
| bill-and-receipt | per-bill ceiling | RM1,000 (mvp.md:407) |
| bill-and-receipt | minimum weight | 200 g (Joel 5 Nov) |
| tender | park window | 10 min (mvp.md:1045) |
| station (per device) | adapter per seam | real |
| station | peer retention (a linked peer holds the forget floor) | 7 days |

**Business day** (Joel 2026-11-06, Q1 and Q2):
- A manager closes the day by hand: `close business day`, a cloud command
  that each station picks up when online. The station then shows "closed" and
  sells nothing until the auto-close time, when the next business day opens.
  A manager can reopen the day before then (`reopen business day`).
- If the day is still open at the auto-close time, each station closes it
  itself with its own clock. Closing needs no network.
- `business day closed` carries `by: manager | auto-close`.
- The auto-close time is the outlet's existing `reportingHour`, which already
  decides which date a sale belongs to. Keeping one fact avoids a second
  setting that could disagree with it. Default 0, so a sale after midnight
  belongs to the next day, as Joel noted.
- A whole hour is enough (Joel Q2), so the field stays an hour.

### 3.6 Seams (ports in the sketch)

| Seam | Port interface | Emulator scenarios | Real adapter | Surface |
|---|---|---|---|---|
| `scale` | `watch(onReading)`, `probe()`; reading = net grams, stable, checksum ok | stable, unstable, disconnected, checksum-error | iMin serial (Kotlin) | device |
| `scanner` | `watch(onScan)`, `probe()` | scan, unreadable, no-scanner | iMin key-wedge (seams/scanner/device/key-wedge.ts) | device |
| `printer` | `print(document, key)`: printed, paper low, paper out, offline | printed, paper-low, paper-out, offline | ESC/POS (Kotlin) | device |
| `card terminal` | built: seams/card-terminal/port/index.ts (`CardTerminalAdapter`) | built: `CARD_TERMINAL_SCENARIOS` there | built: `ghl-x990` in seams/card-terminal/device/index.ts (GHL ECR over `MakanUsbSerial`, live only) | device |
| `qr payment` | `request(amount, key)` gives a QR to show; `resolve(key)` | paid, expired, provider-down | provider (Eugene, item E) | adapters (cloud) |
| `peer transport` | `deliver(peer, batch)` gives a cursor; `listen(onBatch)` | connected, peer-down, lost-ack, slow | LAN HTTP (Kotlin listener) | device |
| `station event store` | `append`, `read`, `cursor`, `advance`, `ingest(peer stream)`, `floor`, `forgotten`, `forget(test epoch before)` | healthy, disk-full | SQLite | device |

Every hardware call takes an idempotency key, which is the event id of the
event that asked for it, as in one-time-code today. **[risk]** A real
adapter that cannot dedupe says so in its port documentation.

### 3.7 Journeys and the demo fixture

These rows go into fnb-pos `docs/spec/mvp.md` (Journeys) first, through item
`pos-adrs`, and then into `tools/features/journeys.json`. Each journey is
proved by a recipe on the emulator.

| Id | Journey |
|---|---|
| `bill-and-receipt.weigh-and-pay` | A customer weighs a bowl, adds drinks, pays by card, gets a buzzer and a receipt with the buzzer big and the receipt number small |
| `bill-and-receipt.member-and-voucher` | A member scans at the start and adds a voucher at checkout; the voucher is a discount before tax; points follow `payment confirmed` |
| `bill-and-receipt.minimum-weight` | A bowl under 200 g is refused |
| `tender.card-declined` | A declined card leaves the draft to pay again; no bill |
| `tender.unresolved-park` | A terminal that never answers parks the attempt; it resolves or abandons in the park window |
| `tender.offline-card-only` | With no internet: card only, QR hidden, vouchers refused, member scan kept |
| `kitchen.ticket-to-served` | A paid order reaches the KDS; bumped; served releases the buzzer |
| `kitchen.paper-when-kds-gone` | KDS unreachable for 30 s: the paper slip prints, selling goes on; later "handled on paper", outage start and end recorded |
| `token-register.clash-warns` | A buzzer still linked on the other station warns and never blocks; stale after 2 h |
| `business-day.manual-close` | A manager closes the day; the station shows closed and sells nothing until the auto-close time, unless a manager reopens it |
| `business-day.auto-close` | An open day closes itself at the auto-close time; the next sale is the next day |
| `station-health.alert-clears` | A printer fault raises an alert and clears itself when fixed |
| `organisation.test-outlet` | A station bound to a test outlet sells with a test band (2026-11-15, Joel "B Nothing": no test band or other test mark now); a voucher applies but stays unspent; the sales stay out of reports and points; a wipe hides them from every view and keeps them in the log |

**Demo fixture** (one recipe, `organisation.demo-shop`, run first by `pnpm dev`
and by the `pos-kiosk-demo` item):
- outlet "KM Test", trading mode test, auto-close 00:00;
- stations `u1` and `u2` (unattended) and `kds-1` (KDS);
- a menu with three bases at a tariff per 100 g, drinks and spice levels;
- buzzers 1-40;
- a member holding the RM10 voucher;
- every seam on its emulator.

All of it is test data on the emulator. None of it touches the live group.

## 4. Synthesis decision

Architect's arena step was not run. It fans out parallel runners, and Joel's
rules require his approval before a fan-out. The note designs the shape twice
by hand instead, and records the rejected shapes in section 6. The base is
"one domain, two runtimes" (3.1). From the other shapes it keeps:
- the station runtime that stamps the context;
- the trading mode as an envelope fact.

## 5. Tradeoffs accepted

- We accept the trading mode on every outlet-scoped envelope (one more field)
  in exchange for a filter that sits in one place and is safe by default.
- We accept that a wiped test outlet's events stay in the cloud forever, hidden,
  in exchange for an append-only log with no exception (ADR 0005). A test epoch
  on each test event makes the hiding one comparison.
- We accept a second compiler target for features (React Native) in exchange
  for one domain shared by the cloud, the station and the CLI. Domain code
  imports only zod, @noble/hashes and libphonenumber-js, which all run on
  Hermes.
- We accept that `money-engine` is a feature with no commands, a library behind a
  domain entry, in exchange for one owner of the money rules, readable from
  its MAP.gen.md.
- We accept the auto-close time at whole-hour granularity (the existing
  `reportingHour`, Joel Q2) in exchange for one fact about where a business
  day ends.

## 6. Alternatives considered

- **A separate POS domain inside `packages/station`.** Rejected. Agents would
  learn two places and two kits. The CLI could not run station logic without
  the app, and CRM-facing facts would be declared twice (red flag: two ways
  to do one task).
- **A test group: a sandbox tenant per live group.** Tenant isolation would
  separate test data for free, and a wipe would drop the group. Rejected:
  - the menu, settings and staff would need copying or a cross-tenant read
    (a risk to tenant isolation);
  - Joel asked for a test outlet and account, not a second business;
  - his one login would need to switch groups.
- **A `test` flag on the station, not the outlet.** Rejected. One outlet's
  reports would mix live and test, and every consumer would join to the
  station binding to filter.
- **Each consumer filters test sales itself.** Rejected. A new report forgets
  to filter by default (red flag: hand-synced list).
- **A KDS-owned token register with a synchronous LAN check.** This was ADR
  0006's design, and Joel replaced it on 6 Nov (R2).

## 7. Joel's answers (2026-11-06)

1. After a manual close the station stops selling until the auto-close time;
   a manager can reopen (3.5).
2. A whole hour is enough for the auto-close time (3.5).
3. Vouchers at a test outlet apply without being spent (3.4).
4. Any manager may wipe a test outlet (3.4).
5. A wipe never deletes: a `test outlet wiped` marker and a new test epoch;
   the old test events stay in the cloud, hidden from every view, the
   test-sales view too; a station may clear its local copy (3.4).

## 8. Risks

- **Expo/Metro must load the domain's `.ts` import extensions.** The first
  task of `packages/station` is a spike that bundles `features/*/domain` on
  Hermes.
- **The iMin install policy refused our APK** (Eugene). Until it is solved,
  the device adapters cannot be proved on the Crane 1. Everything else is
  proved on the emulator.
- **The ADR files are the old drafts** (AWS Malaysia, TV board, a synchronous
  token check). This note assumes the 2026-11-06 amendments that item
  `pos-adrs` writes in.
- **Glossary gaps.** "Bill", "receipt" and "tender" (bare) have no entry in
  CONTEXT.md, and the spec event `buzzer assigned` uses the avoided word
  "assignment". `pos-adrs` should settle these before the shape PRs, because
  F07 checks them.

## 9. Next step

On approval: one PR that adds the two surfaces to `layout.json` with the gen
and check support, `packages/station` (kit, runtime, emulator target on
loopback, with a fixture feature), the `trading` field and its runtime filter,
and the T09, T10, R25-R27 and F16 rules with probes. Then each feature's shape
PR, starting with `bill-and-receipt`.
