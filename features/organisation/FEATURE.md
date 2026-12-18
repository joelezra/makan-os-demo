# organisation

The group's brands and outlets: the least the CRM needs so a redemption can
name the outlet it happened at and the business day it belongs to (CRM ruling
of 2026-10-14). Nong Geng Ji and Kampong Mala are brands of one group; an
outlet belongs to one brand. Pillar none: every pillar reads it.

- An outlet's business day closes at its reporting hour (CONTEXT.md), in
  the clock of the outlet's market. CRM computes the business day of an
  outlet-scoped event from it.
- How the group's and each outlet's business days close (business-day-close.md
  B15): `set group closing` (flexible, the default, or fixed) and `set outlet
  closing` (flexible, fixed, or `group` to follow the group). `closings` keeps
  every change with when it was made; business-day reads it. Owner only in
  the spec; a manager sets it until an owner role exists.
- The group's market is the country it trades in, Malaysia (`MY`) or
  Singapore (`SG`): `pnpm pos organisation set-market --market SG`, run once
  on a fresh deploy before the first brand. What a market means (phone
  country, clock, currency, locale) is the table in `@makan/contracts`
  (`MARKETS`); this feature owns only the choice, in the public `market`
  projection. A group that never set one is Malaysia (`marketOf`). Amounts
  carry no currency, so the market is set once: another market is refused
  `market already set`, and once the group has a brand or an outlet
  (`market-in-use`) a move away from what it trades as is refused `market
  already in use`. Asking for the market the group already has records
  nothing.
- An outlet trades in the group's market unless it names another (`set
  outlet --market SG`, Joel's ruling of 2026-10-15): that is how a group
  gains its second market, since the group's own stays fixed once it trades.
  Everything decided at the outlet follows its market (`marketAt` in
  `@makan/contracts`); everything group-wide, the group's. An outlet's market
  is set once, like the group's: naming another later is refused `market
  already set`, and changing its name or hour without one keeps it.
- An outlet is live unless it is added with `trading: test` (`set outlet
  --trading test`): a test outlet's sales never reach reports, points or
  e-invoice. The mode is fixed when the outlet is added; naming another
  later is refused `trading mode fixed`.
- Legal entities, tax identity and the menu's brand ownership arrive with the
  POS; they extend these records, they do not replace them.
- Set from the terminal for now (`pnpm pos organisation set-brand`,
  `set-outlet`, `set-market`); a command center page follows when the POS
  needs one.
- A brand's logo is uploaded by a manager to the public `brand-logo` media
  slot (`MEDIA_SLOTS` in domain/values.ts: PNG or WebP, no SVG) and its URL
  passed to `set brand` as `logoUrl`; `name group` takes one too, for the
  pages that belong to no one brand (a plain sign-up). Either command left
  without `logoUrl` keeps the logo the face has; `removeLogo`
  (`--remove-logo`) takes it away, and both together are refused
  (`logo given and removed`).
- A square logo (`squareLogoUrl`), for square places like a member QR's
  centre, is uploaded to the same `brand-logo` slot and taken by both
  `set brand` and `name group` (a member who joined on a plain link sees the
  group's face). It follows the same rule: kept when left out,
  `removeSquareLogo` (`--remove-square-logo`) takes it away, both together
  are refused (`square logo given and removed`).
  Nothing renders it yet. A `set brand` left without `mark` keeps the mark the
  brand has.
- The group's header photo (`headerPhotoUrl`, `name group` only) is
  uploaded by a manager to the public `header-photo` slot (PNG, WebP or
  JPEG, up to 512 KB, no SVG) and drawn behind the band at the top of a
  member's page, whichever brand the page is in, under a dark tint
  (`--photo-tint`) that keeps the white greeting readable; it fades in over
  the red band once loaded and the band keeps its height. No photo keeps
  the plain red band. Same rule as the logos: kept when left out,
  `removeHeaderPhoto` (`--remove-header-photo`) takes it away, both
  together are refused (`header photo given and removed`).
- A station is a device at an outlet (later ruling of 2026-10-14). The
  command center sets each outlet's stations with `set station` (its id,
  outlet, name, role `cashier`, `voucher`, `unattended` or `kds`, and its
  receipt letters `stationCode`), before any device is bound: a station set
  and never bound shows "not set up" (`series`, `seenSeries` and `boundAt`
  null on its `stations` row). Letters another station of the outlet holds
  are refused `station code taken` (`station-codes`, by outlet), and a
  station stays at the outlet it was set at (`station in another outlet`):
  a device moves by a scan onto a station set at the other outlet (D-026
  shape addenda 9c, 10.2).
- A device is bound by a scan (D-026 shape addenda 9c, 10). It makes its own
  secret and shows only the hash as a pairing QR (`MKP1:`, `kit/claim.ts`); a
  manager picks the station on a phone and scans it, which issues `bind
  station` {stationId, outletId, claimHash}. The outlet rides along so the
  staff gate holds an outlet manager to their own outlets; a station not set
  is refused `station not set`, one set at another outlet `station in
  another outlet`, and a hash a device took or passed, another group holds,
  or another station's scan still waits on `pairing QR already used`
  (`pairing-holders`, across groups, read with that station's row: a later
  scan of that station or an unbind frees a scan no device claimed; unit
  5's claim route must read that row too). `station bound` keeps its full v2
  payload, its name, role and letters copied from the station row. Every
  scan is a bind, so a new device on a station is a reset.
- Each bind starts the station's next series: 1 for a station never
  bound, else the higher of the row's `series` and `seenSeries`, plus one.
  `previous` on `station bound` is the series it closed, with its login (null
  when no device took it) and `uploadUntil`, the command's time plus 7
  days.
- A token bind is the interim path for the voucher station and cashier
  redeem set-up screens until they adopt the scan in #290 (D-026 shape
  addenda 6, 7): {stationId, outletId, name, role, stationCode?, token}, the
  station named in full, refused `station in another outlet` for a station
  already at another outlet, with letters or without; its hash (`legacyTokenHash`) the station's login at
  once. For a kiosk or KDS at a trading outlet it is to be refused `pairing
  scan needed`: declared now, raised in #290 once a scan gives a working
  login (D-026 shape addendum 10.2, deferred). A `station bound` v1 (token
  only) reads as series 1 with its token's hash as the login, so a station
  bound before v2 keeps signing in.
- The cloud signs a station in through the manifest's `stationPass` (D-026
  shape addendum 8): it looks the `Station:` credential up in `station
  logins` by both hash forms (`station token:` as `legacy`, `station
  login:` as `login`), each answering only for its own form, then reads the
  login's station row, and only the station's current login, of its
  current series, signs in: a token a later bind of the same series replaced
  (two v1 binds both read as series 1) is refused. With staff signed in, the command carries the station beside
  the staff actor; with nobody signed in, the station itself is the
  `device` actor, which may read its own row of `stations`. Binding a
  station again closes its login at once for everything but the upload of
  its own series' stream.
- The cashier station's setup is on crm's redeem page; the voucher station's
  comes with crm's draws.
- A group may hold hosts of its own domain (`member.kampongmalamy.com`):
  its customer pages (join, member, privacy, voucher station) open there
  with no group id in the path, and the links and card QR codes the system
  makes for it carry the earliest added host it still holds (`hosts`, read
  by a manager or a cashier). Only our ops add or remove one (`add host`,
  `remove host`, with `Authorization: Ops <OPS_TOKEN>`), never a manager. A
  host is one group's: `host-holders` is the across-groups projection the
  cloud resolves a request's host through (the manifest's `hostDirectory`,
  packages/cloud/src/http/hosts.ts), and another group adding it is refused
  `host taken`.
- Series and bindings (fnb-pos `docs/spec/station-stream-epoch.md` and
  `station-sync.md`; makan-os-chief `items/station-upload/sketch.md`): each
  binding of a station starts its next series, and this feature owns the
  bindings and logins behind it.
  - `take series` (the claim route, as the system): a device a manager
    scanned takes the series the station's latest scan started, once, with
    its login's hash (`series taken` carries the scanned `claimHash`, which
    `pairing-holders` marks spent, so a scan of a spent QR is refused
    `pairing QR already used`), how far it holds the previous stream (0 when
    it wrote nothing), the series it holds, and the highest series the
    cloud's ingest cursors hold. `series taken` gives the login a row of
    `station logins`. A series not above what the kiosk or the cloud saw is
    `series passed`, never refused, and spent like a take, so the next bind
    numbers past `seenSeries`. A second take, a take after a pass and a take
    of a series a later scan or token bind closed are refused `series
    already taken`, so a wiped kiosk shows a new pairing QR; a take after
    the station was unbound is refused `station not bound`.
  - `start series` (decided at the station): the first event of a new
    series on a kiosk that kept its previous one, naming where that stream
    ends.
  - `rename station` {stationId, outletId, name}: the name only, never a
    reset: the login, the series and the letters stay. It names the
    station's outlet, so the staff gate holds an outlet manager to their own
    outlets' stations (refused `station in another outlet` otherwise).
  - `unbind station` {stationId, outletId, reason} (Joel 2026-12-03): cuts a
    lost or stolen device off at once. `station unbound` empties the
    `stations` row's `loginHash` and `uploadOnly` and sets `unboundAt`, so
    no login of the station signs in or sends, with no 7 days: the current
    login, a scan no device claimed yet, and the logins of older replaced
    devices still in their 7 days. The row keeps its letters and its
    `series`, so the next scan starts the series after, gives the cut login
    no 7 days and clears `unboundAt`. A scan it cut frees its pairing QR,
    since the `stations` row shows the station unbound, so the same device
    can be scanned onto another station of the group. A reason of 10 to 500 characters,
    trimmed (`reason missing`). Unbinding a station no device holds records
    nothing: one never bound, one already unbound, or one whose series was
    passed and whose closed logins are past their 7 days. Its sales the
    device never sent show as a gap in the nightly check.
  - `station logins`, keyed by login hash, holds the form, station, outlet
    and series of each login. The `stations` row holds the current `series`
    and its `loginHash`, and `uploadOnly`, the closed series of the last 7
    days {series, loginHash, uploadUntil}, which each bind appends to and
    prunes past their time: a login is upload only while its series and its
    login hash match an entry listed there and the cloud's clock is before
    that entry's `uploadUntil`.

## Coming in the later units of the station upload

- The store per series (unit 2), the cloud ingest with its test and live
  filter, kept-aside appends and the safety stop (unit 3), the station's
  outbox (unit 4), and the device's pairing with the claim route, `POST
  /api/station/claim`, which issues `take series` (unit 5).
- `pairing scan needed` raised once a scan gives a working login (#290).
