# crm

Member sign-up on the public page: phone verified by a one-time code, name,
gender, birthday with year, a yes or no per marketing channel (no stays
allowed), the page's language (asked nothing), source tag from the link, one
member per verified phone, and the vouchers its campaigns give. Pillar CRM;
group scope; cloud-written. Everything derivable from code is in
MAP.gen.md beside this file; this file holds only what is not.

## Invariants

- The log holds no personal data and no secret. The phone and the code hash
  live in the `phone challenge` record; phone, name, gender, birthday,
  year of birth in the `member` record (no race: store migration 0011 wiped
  the answers given while sign-up asked it). Events carry `challengeId`
  and `memberId` (ADR 0005 Q5.2 b, register 7.5).
- `join` has no phone field. The member's phone is the one the challenge
  verified, so a member always has a verified phone by construction.
- `start sign-up` answers the same for a member's phone and a stranger's, and
  always sends the code. Only a right code (`verify sign-up code`, or `join`
  with a code) says "already a member", that is, only to whoever holds the
  phone. Cost: one SMS per repeat sign-up.
- One open challenge per phone; a repeat request leaves the code in play and
  its wrong tries as they are until the new code is sent, so a stranger asking
  for the phone voids nothing. Only the latest sent code is good, and its
  request list is the per-phone rate limit.
- Every send attempt is in the log: `sign-up code sent` or `sign-up code not
  delivered` with its reason, even for a challenge swept before the send
  (`no phone on record`).
- A code is good for `codeTtlMinutes` (10, the life the SMS states). A phone gets `maxAttempts` (5)
  wrong tries a market date, every code of the day together, so asking again
  resets no guess count. A wrong code is an accepted `sign-up code rejected`,
  so the count is on the record and survives. A phone out of tries is refused
  `too many codes` (with `wrongCodes: true`) until the next market midnight,
  unless an owner or outlet manager unlocks it from the members page (`unlock
  sign-up phone`, whose event names only the challenge id; it also forgets the
  day's sends, so the next request sends a code at once).
- One member per phone per group (record identity, keyed by HMAC), one
  `voucher issued` per member (decider). Together: one voucher per verified phone.
- `join` must quote the notice version in force (`crm-settings`), so consent is
  always to a known text.
- Consent is withdrawn per marketing channel by a compensating event; the
  recorded consent stands.
- A challenge is deleted 24 hours after its last write. A member record stays
  until erased.
- `erase member` (ruling 8 of 2026-10-07) is a support operation, not a
  button: `pnpm pos crm erase-member --member-id <id>` with a staff actor
  (Joel, 2026-10-12; any staff at the pilot). It deletes the member
  record's phone, name and birthday and any phone challenge holding the phone,
  and keeps the keyed hash of the phone (`keepIdentityKeyOnErasure`). The log
  stands: `member erased` carries the member id only, and the `members` row
  stays by id with `erasedAt`. A re-sign-up with that phone is answered as for
  a stranger and, after the right code, refused `member erased`: no second
  member, no second voucher. `member-count` keeps the sign-up history (total,
  by source, by date) and counts erased members apart (`erased`); the members
  page's "Total members" counts only members not erased (`total - erased`),
  with no erased note (Joel, 2026-11-10).
- `members` lists newest first (`order: 'descending'`, member ids are
  UUIDv7): a member who just joined is the first row, `after` pages to older
  members, and the members page's 5-second read puts a new member at the top
  while the older pages shown stay (Joel, 2026-10-13).

## Vouchers, offers and campaigns (ruling 2026-10-14)

- An offer is a catalogue entry: what it gives and its terms as data.
  `publish offer` again makes the next revision; a campaign pins the
  revision current when it is set, and `voucher issued` carries the terms
  whole. A republish sets every open campaign giving the offer again at the
  new revision (weights and quantities kept) and, with `vouchersGiven:
  follow` (the default; `keep` gives the new revision to new pick-ups only),
  moves each unused voucher to it (`voucher revised`, with its face value
  before): validity days count again from the day it was given, until and no
  end apply as written. A voucher whose new last day is already past, or
  whose benefit was personalised, keeps its terms, and one already past its
  current last day never moves; used, revoked and lapsed vouchers never
  change, and an edit never lapses one. `offer revised` records what one
  republish did; `offer-vouchers` (offer to voucher ids) lets the decider
  find the vouchers. Redemption reads the voucher row, so a held RM5 that
  became RM10 redeems as RM10, and campaign results move by the face
  difference.
- An offer's terms name the order types its vouchers work for (`orderTypes`:
  dine in, takeaway or both; ruling 2026-11-18). `publish offer` refuses a
  missing or empty choice as invalid input: there is no default, so the new
  offer form and the campaign wizard start with none ticked. An offer
  published before the term reads as both, so its vouchers work as before;
  its edit form starts with both ticked. The member page's voucher rules say
  "Dine in only" or "Takeaway only". The kiosk's `hold voucher` refuses
  another order type (`another dining mode`); the cashier's redeem has no order
  type and enforces nothing yet.
- A campaign gives one to ten offers, with a rule: `all` of them, or
  `random one` (two or more; the pick is the hash of the command id and the
  campaign, so even, and the same on a replay). How members get them:
  `on join` (every new member who joins through no other campaign's QR),
  `by link` (its source tag is the event QR, `/join/:groupId?s=<tag>`; up
  to `MAX_PLACEMENTS` placements, each a name, its own tag and QR, and
  optionally one offer of the campaign as its own voucher, else the
  campaign's reward by its rule; a joiner's source is the scanned tag, and
  the campaign's own link whose `utm_source` names one of its placements
  counts as that placement; every tag, own or placement's, is held by one
  open campaign, else `source in use` or `source listed twice`), `by draw`
  (a voucher station's presses), a referral or an audience (one offer
  each). No campaign is built in (later ruling of 2026-10-14): the owner
  sets every one, an on-join one included, and may leave none, so a join
  can give no voucher. Vouchers the old
  built-in opening campaign issued stay in the log and stay valid.
- Outside its dates, weekdays or hours (in the clock of the group's
  market), past its cap or over its budget (face value issued: amount off, or
  a percent off's cap), a campaign withholds its voucher with the reason
  (`voucher withheld`); the join stands.
- Each offer of a campaign may carry a merchant-set `quantity` (how many to
  issue, none for no limit; `set campaign` takes `quantities`, one per
  offer). An offer that issued its quantity is used up: the campaign link
  skips it (`all` gives the rest, `random one` draws by weight among those
  left), and its own QR, card, draw or audience run for it is withheld as
  `campaign full`, as is a campaign with no offer left. A new member through an event QR or a draw gets that
  campaign's vouchers only, each with its own id (`recordIdOf(joinCommandId,
  n)`).
- A voucher good for N days is good to the end of the Nth day in the group's
  market, counted from its first day (`startsOn` when later than the issue).
- Every clock CRM reads is a market's (organisation `set market`, read
  through `marketOf`; a group that set none is Malaysia). What is decided at
  an outlet reads that outlet's market (`marketAt`: the one `set outlet`
  named, else the group's; Joel's ruling of 2026-10-15): an identification,
  a redemption (its weekday and hour window too), a press on a voucher
  station and the claim of its draw, so a Singapore outlet of a Malaysian
  group stamps its business day `Asia/Singapore`. Everything group-wide (a
  join, a sign-in, an event QR, a printed card, an audience run, a referral's
  vouchers, the member count) reads the group's. The decider loads
  organisation's `market` row wherever it reads a clock and writes
  `expiresAt` at the market's offset and the business day with its zone.
  `identifications` shows each scan's business day.
- Pages write money, counts, dates and times with the kit's `marketFormat`
  in the group's market (`formatOf(faces)`), the redeem page in its
  station's outlet's; currency labels and phone hints are the market's
  (E09 bans a page's own locale, zone or offset).
  Projections never read settings: `lapse-calendar` keys a voucher by the
  date written in its `expiresAt`, `member-activity` reads hours in the zone
  its `member identified` was stamped with, and `member-count` consumes
  `market set` (the first kind CRM consumes from another feature) and counts
  joins by date in the market it holds; joins counted before keep their
  dates.
- `voucher issued` v1 (the opening voucher before campaigns) reads as the
  latest version, of the built-in opening campaign as it was, with the member
  id as the voucher id; `campaign set` v1 reads as a campaign of its one
  offer, rule `all`: the store upcasts on read and never rewrites the log. A projection that is new or
  whose definition changed is rebuilt from the log when the store migrates.

- The campaigns page (`/crm/campaigns`, staff) lists the open
  campaigns newest first, the ended ones only once "Show ended" is ticked
  (after the open ones), with their results (taken, used, use rate, face value
  used, turned away; draws pressed and claimed; came back with the voucher
  against the holdout for an audience campaign). "New campaign" is one short
  form: how members get it (event QR, voucher station, on joining), one to
  ten vouchers and, for several, all or one at random; the terms are shared
  (days, good for, food only; hours, minimum spend, giving dates, cap, budget
  and the link name under "More terms"). It publishes an offer per voucher,
  then sets the campaign; an event QR then shows its QR and link, a draw the
  link a manager opens on the voucher station. Ending asks once.

## Voucher stations and draws (later ruling of 2026-10-14)

- A voucher station is a station (`organisation`) bound as `voucher`;
  `set voucher station` points it at an open `by draw` campaign. A press is
  `make draw` through the station (the `device` actor, no staff signed in):
  the offers the rule picked, behind a single-use QR, at the station's
  outlet (`draw made`, outlet-scoped). The QR is the join page with the draw
  and the station as the source (`?s=<station>&d=<draw>`).
- Scanning it claims the draw: `join` or `sign in member` with the draw, or
  `enter campaign` with it on a phone that holds the pass. The member gets
  exactly the drawn offers (`why: drawn`, the voucher names the draw), and
  `draw claimed` records the claim at the station's outlet. One reward per
  member per campaign: another draw of a campaign the member holds is
  refused `already entered` (a join or a sign-in records it withheld); a
  claimed draw is `draw used`.
- The station page (`/v/:groupId`, public): no binding asks a manager to
  sign in (sign-in comes back), who picks the outlet, the draw and a name;
  the page binds the device with a token it keeps, points it at the draw,
  and signs the manager out. A press that cannot reach the cloud, or a draw
  that is not giving now, says to ask staff and shows no QR.

- The members page's "Find a member" takes the phone the member says, in
  any country code (the join page's parser), or a 6-7 digit member number,
  reads `members` by phone or `memberNumber` and shows the masked phone,
  name, member number, when and through what they joined, and every voucher,
  usable first. An outlet manager finds by phone only: member numbers run
  one after another, so the cloud never answers a manager a read by number
  (G06). The members list, sheet and Excel export show the number.
- The members page's "Export to Excel" (ruling of 2026-11-13) is a
  manager's only: the file holds the members the search and filters let
  through, each with the full phone and the birthday as one date
  (1990-03-14; "14 March" for a member with no year on record), beside
  gender and year of birth. The page asks `export members`, 500 ids a page
  under one export id; the cloud reads the values from the member record
  onto the answer and logs `members exported` per page: the member ids, how
  many, the export id and whether it is the last, with who and when on the
  envelope, never a value nor the filter. A cashier has no button and the
  cloud refuses theirs. An erased member matches nothing, so their row
  keeps blank cells. `reveal member details` still takes the purpose
  `export` (masked phone, birthday month) for a page opened before this
  shipped; the page no longer sends it.
- The export also writes each member's "Membership level" and "Cashback
  (RM)": `standingOf` over the `membership` row and the group's
  programme, the cashback as a number in the market's currency so a sheet sums
  it (KM data analyst, 2026-11-19). One source column, "Source", the `?s=`
  tag every member has: "UTM source" copied the same tag and was blank for
  a bare link, so the export dropped it. A "Credit balance" column comes
  when a stored credit (top-up) does; there is none today.

## Cash voucher cards: making a run (ruling 2026-11-13)

A print run of the kind `cash voucher card` (`print cards`, staff) makes cards
that are the voucher itself: whoever holds one scans it at a station, with no
sign-up. The cloud makes each card's code and answers the codes once, in the
answer to the request that made the run. Nothing keeps them: the events and
rows hold a keyed hash per card, never a code.

- On the campaign's cards view a manager fills the form (voucher of a fixed
  amount, how many, the serial format, the last day, the first day when it is
  not today, and the order types the cards work for: dine in, takeaway or both,
  ticked by the manager with none ticked at the start), checks the totals and
  makes the cards. The page then offers the file once (`<prefix>-cards.zip`,
  made in the browser: a PNG QR code per card named by its serial with the
  serial printed under it, and `codes.csv`: `serial,qr_text,last_day`, the QR
  text being `KMV-` and the card's ten characters, never a link) and leads
  nowhere else until the manager ticks that the file is saved. The page shows
  no code.
- A run already made makes its QR files again from the codes file the manager
  picks on its section of the cards view, in the browser: no request carries
  the file. Each line is checked against the run (`readCashCardSheet`,
  `domain/values.ts`); a bad line or another run's file makes nothing and the
  page names the line and why; voided cards are left out of the new ZIP.
- On a phone (a screen at most 767px wide, or a finger as the only pointer;
  a tablet with a mouse or trackpad counts as a computer) the cards view
  offers no form and says to make the cards from a computer; the runs stay
  readable, and a file or lost-codes step already showing stays. This is a
  page rule only: the terminal is the other way in.
- From the terminal: `pos crm print-cards ... --codes-to <file>`. The file is
  made before anything is sent (mode 600, never over a file that is there),
  and it is removed whenever it was not written whole, so a file that exists
  after the command holds every code.

Runbook, when the codes of a run are lost:

- The answer with the codes never reached the page (the connection dropped
  and the page asked again): the page says so and voids the cards on one press.
- The codes file was not written whole after the run was made (the disk was
  full, the write failed): the file is gone and the run stands. Void that
  range of serials (`void cards`, or "Void lost cards" on the cards view) and
  make the run again.
- The file was saved and later lost before printing: the same, void the range
  and make a new run. There is no second download.

Make the new run from another first number: the page does not make a serial
of the campaign twice, so a voided card and its replacement never share one.

## Member numbers, tiers and offer pictures (rulings of 2026-10-29)

- `join` gives the member the next member number: 100001 first, then the
  one after the highest given (`member-count.lastMemberNumber`), so a number
  is never reused, even after erasure. A member who joined before numbers
  gets one through `number member` (`member numbered`, refused `already
  numbered` for a numbered one); the log is never rewritten. The one-time
  backfill is the `number members` check
  (`checks/number-members.check.ts`), oldest first and safe to rerun.
- The member page's pictures (a cashback icon, an info icon, a store icon, a
  mascot and the invite card's art) live in `crm settings.pictures`, set with
  `set membership pictures`: media ids of the public `tier-badge` slot (PNG or
  WebP, up to 512 KB). One left out keeps the one in force; null removes it.
  Settings written before them hold the pictures of their points rules.
  `change crm settings` keeps the pictures, voucher conditions, brand
  conditions, daily code budget and per-phone code limits when it leaves them
  out, and never sets the count start or the cashback terms.
- The member page's card shows the tier (its badge over its name, the name
  alone without one; with a mascot set, the mascot in the badge's place for
  every member; it opens nothing) and the cashback (its picture over the
  amount, else a card icon and the word), with the info icon at the cashback's
  top right only when the group set cashback terms (below).
  The tiers sheet the info button opened before (each tier's badge, the spend
  that reaches it, its rate, "How it works" and an example at the member's
  tier) is kept in the kit and as `tiersSheet` in `ui/member.tsx`, with the
  tiers' words and rates, but nothing opens it (Joel, 2026-11-11, option A).
  The store icon stands in the bag's place on the member page's
  Rewards store row, in the same box; without one the row keeps the bag.
- The cashback terms (`crm settings.cashbackTerms`, set with `set cashback
  terms`, staff; journey `crm.cashback-terms`): the date they were last
  updated and, per language, a title, a short summary (up to 6 lines), the
  numbered points (up to 20) and an optional closing line. English is
  required; Malay and Chinese are optional and a page in either reads the
  English until set. A line marks bold only with `**...**` runs, and a line
  whose `**` do not close is refused. A set with no terms takes them off;
  the group's other CRM settings stay. The public `cashback-terms`
  projection holds them (null once taken off, no row before the settings'
  first change). The member card's info button opens a bubble that
  grows out of the button and hangs from it, its pointer's tip on the icon
  (Joel, 2026-11-12; it closes on its X, a tap outside, Escape and the
  phone's back button), with the
  summary and a "Read the full terms" link (in the page's language) to
  `/cashback/:groupId`, public with no sign-in so a receipt or poster can
  link it: the title, "Last updated" date, numbered points and closing line;
  "There are no cashback terms yet." when none, an error with a reload when
  the read fails. With no terms, the card shows no info button, and a card
  whose read failed shows none either.
- An offer has one picture (`set offer image`, no new offer revision),
  uploaded by staff to the public `offer-image` media slot; every voucher of
  the offer shows it, those given before too. No picture keeps the coloured
  value tile.

## The member pass

- The browser makes a random member pass and sends it with `join` or
  `sign in member`; the `member pass` record keeps only a hash of it, as the
  record's identity, one per member: a sign-in on another phone replaces it,
  and the earlier pass stops working at once. `erase member` erases it.
- `Authorization: Pass <pass>` is the `member` actor (cloud auth resolves it
  through the manifest's `memberPass`); `pos ... --as member:<pass>` on the
  CLI. A member reads only projections that name a `memberField` and only the
  rows holding its own id (`vouchers`).
- A member who scans an event QR on the phone that holds the pass takes the
  voucher with `enter campaign`, no code; on a new phone, the right code
  answers "already a member" and the page signs in with the same code
  (`sign in member`), which gives the link's voucher too.
- `voucher viewed` is recorded the first time the member page shows a voucher.
- The member page (`/m/:groupId`, public) is the pass's home: the browser
  keeps the pass in localStorage per group, shows one card: the tier and
  cashback, then the pass as the member QR (error correction H) on a red
  block, the group's or brand's square logo small in its middle (its short
  mark on a red tile until one is set), the member number and the member's
  own invite code (the one the invite card shares; its line keeps its place
  when there is none, and the phone never keeps it) under it. The
  card keeps its size from the first paint: a repeat visit draws the tier's
  name and the pictures as this phone last read them (localStorage, forgotten
  on sign out) while it reads them again, never the cashback amount (a quiet
  bar holds its place) and never a label (each from the language in use). Then
  the usable vouchers with their terms in plain words, the used and ended
  ones, and, while a referral campaign is open, the invite link (WhatsApp
  share with the code beside the link, copy the link, copy the code). No pass, or a replaced one, asks for the phone and a code (`sign in member`). The join page with a
  stored pass goes straight to it with the link's source (`enter campaign`).
- Sign-up accepts any country code: a Malaysian number must be a mobile
  (01x), any other valid number is taken as given.

## Identify and redeem at a cashier station (rulings of 2026-10-14)

- Staff signed in at a cashier station scan the member QR (the member pass):
  the command comes through the station (`organisation`'s stations, the
  `Station` token), so nobody keys or picks the outlet. `member identified`
  names the station and is outlet-scoped, with the outlet's business day
  from its reporting hour; the staff are the envelope's actor. Anywhere but
  a cashier station is refused `not at a cashier station`; a pass nobody
  holds (an old QR, a screenshot of a replaced one) `unknown member pass`.
- `redeem voucher` names the identification and the voucher, after staff
  confirmed the voucher's terms on screen (food only, minimum spend and one
  voucher per bill are shown and confirmed until the POS bill exists).
  Refusals, in order: `not at a cashier station`, `scan the member QR again`
  (no identification, one made at another station, or older than 15
  minutes), `one voucher per visit` (the identification already
  redeemed one), `not this member's voucher`, `already redeemed`, `revoked`,
  `not valid yet`, `expired`, `outside its days and hours` (with the window).
  `voucher redeemed` names the station and is outlet-scoped; the staff are
  the envelope's actor. The vouchers row keeps where and by whom: outlet,
  station, staff.
- `revoke voucher` takes back an unused voucher with a reason.
- The kiosk's hold (voucher money rule 6) is the next section.

- The redeem page (`/crm/redeem`, staff) is the cashier station:
  a signed-in manager sets the device up once (outlet and station name;
  `bind station` with a token the device keeps), and from then on staff sign
  in once per shift (sign-in comes back to the page) and only scan and tap
  Redeem. A device whose binding was replaced is asked to set up again. The
  camera (decoded in the page with jsqr,
  loaded only when the camera starts) or a QR scanner typing into the field
  reads the pass; the member's usable vouchers show with their terms, one is
  picked, and one button redeems it ("Redeem · food only, one per bill"),
  which stands for staff's confirmation of the terms. A refusal shows in
  plain words with the member still on screen; `scan the member QR again`
  and `one voucher per visit` go back to the scan. The camera stays on
  between customers.

## A member's voucher at the kiosk (fnb-pos docs/spec/kiosk-vouchers.md section 4)

Proved by the `crm.voucher-hold` recipes. Every command here is decided in the
cloud only. **Offline there is no hold**: a kiosk sends them through its cloud
link and never accepts one itself; with no link it holds nothing, gives no
voucher discount and the order goes on as a guest order (Joel 2026-11-18,
spec section 6). A release, and the redeem of a bill whose link dropped while
its payment was under way, wait in the kiosk's outbox and are sent when the
link returns.

- `identify member` from a kiosk names the draft (`draftId`): the
  identification is bound to that kiosk and that draft, for the draft's life.
- `member-vouchers` is the kiosk's read: by its own identification, the
  member's vouchers not used, revoked or lapsed, each with its terms and the
  draft that holds it. Only the kiosk that scanned the member last reads it.
  The kiosk greys the ones this order cannot use (order type, days, hours,
  outlet), with the reason; `hold voucher` refuses the same in the cloud.
- `hold voucher` (the kiosk itself, `device`) holds one voucher for a draft
  and answers the terms the kiosk prices with (`voucher held`: offer
  revision, benefit and face value, minimum spend, food only, order types)
  and the window the hold stands with no word. `replacing` swaps in one
  decision. Refusals, one reason in this order: `not at an unattended
  station`, `scan the member QR again`, `earn only` (a typed phone; declared,
  not reachable until CRM records a typed-phone identification), `not this
  member's voucher`, `used`, `revoked`, `expired`, `not valid yet`, `wrong
  outlet`, `another brand`, `another dining mode`, `outside its days and hours`, `not with a
  voucher card`, `second voucher`, `held on another order`. A resend from the
  draft that holds it changes nothing.
- `give voucher back` lets it go with the reason (VOUCHER_RELEASE_REASONS);
  from a draft that does not hold it, it changes nothing.
- `redeem voucher at payment` is sent by bill-and-receipt's reaction to `bill
  issued`, keyed by the draft and the receipt's full number (`U1-20261118-0001`,
  unique with the outlet). One voucher per draft and per receipt: `second
  voucher`. A redeem from a draft whose hold lapsed is still recorded; when
  another bill used the voucher since, `voucher redeemed` is marked `again`,
  never dropped. `discountSen` is bounded by the face value the hold fixed.
  Readers that count redemptions skip `again`.
- The hold window is the group's setting, `voucherHoldSeconds` (default 330,
  5.5 minutes, Joel 2026-11-19; 120 to 3600; `change crm settings` keeps it
  when left out), one setting for a member's voucher and a cash voucher card.
  It counts from when the kiosk goes quiet, not from the hold: the kiosk sends
  `keep draft holds { draftId, paying }` on the diner's actions at most once
  every 60 s, and with `paying: true` when a payment attempt opens; one
  command for whatever the draft holds (draft-vouchers), recorded as `draft
  holds kept`. Refused `not at an unattended station`, `nothing held` (never
  held, given back, redeemed, or a draft the cloud never saw), `hold lapsed`
  or `day closed`, so the kiosk drops the discount; a keep at the same time
  as, or older than, the newest one is accepted with no event. The lapse
  rule: a hold lapses once the time since it was taken or last kept passes
  the `holdSeconds` it was taken under, unless a paying keep pinned it; a
  pinned hold stands until redeem, give back or the end of its business day.
  Any hold, pinned or not, lapses once the business day it was taken on has
  ended (`lapse voucher holds`, every 5 minutes), so a kiosk that died
  mid-payment cannot lock a voucher forever, and a paying keep sent after the
  day turned is refused `day closed` before the diner pays. The
  takeover in `hold voucher` and `hold card` applies the same rule itself,
  never waiting for the sweep. The holds projections carry what the rule
  reads (`holdSeconds`, `businessDay`, `keptAt`, `pinnedAt`). A card's hold
  takes the setting too (`card held` v2 carries `holdSeconds`; v1's
  `holdMinutes` upcasts times 60). "Day ended" is the business day by the
  outlet's reporting hour; a manager's early day close does not end it yet.
- One discount per bill (Joel 2026-11-19): a draft or receipt that holds or
  used a cash voucher card is refused a voucher (`not with a voucher card`),
  and one that holds or used a voucher is refused a card (`not with an
  e-voucher`), at the hold and at payment.
- `redeem voucher` at the counter refuses a voucher a kiosk holds (`held on
  another order`).

## Invite a friend (ruling 2026-10-14)

- Every member has an invite code: 8 Crockford characters from a hash of the
  member id, so the link (`/join/:groupId?r=<code>`, plus `brand=` when the
  member page has one) names no member id. The join page reads a bare `r` as
  source `invite` with utm invite / link / invite, as the long link
  (`?s=invite&r=<code>&utm_...`) spelled out; an explicit `s=` or `utm_` still
  wins, so links already shared count the same (features/crm/ui/utm.ts). `invite-codes` maps it back; `invites` is the member's own row (friends
  joined, qualified, rewards).
- `join` with an invite code links the friend (`member referred`) unless the
  inviter was erased. The friend gets what any joiner gets.
- The friend's first redeemed voucher qualifies the referral
  (`referral qualified`) and, in the same decision, gives the inviter the
  open referral campaign's voucher (`why: referral`), up to that campaign's
  `rewardsPerInviter`; past it the reward is withheld (`reward cap reached`).
  One referral campaign is open at a time.
- The member page reads it from `open-referral` (public, one group row: the
  campaign id, `to`, `trigger` and entry dates, null when none is open) and
  shows the invite only while today, in the group's market, is inside its
  entry dates, its reward line worded from `to` and `trigger`. When only the
  friend is rewarded the page counts friends joined, no rewards.
- With the group's `inviteArt` set, the invite card draws that art
  behind its words at a fixed height: the headline "Bring your Kaki, Share
  KM together! 🔥" (ms and zh are drafts awaiting the client's native
  check), no reward line, the "Invite a friend" button and the count.
  Without it the card is the plain dark one.

## Campaign results, lapses and finding a member (ruling 2026-10-14)

- `campaign-results` counts, per campaign, every step of the voucher life
  from its events: issued, withheld by reason, viewed, redeemed, revoked,
  lapsed unused, face value issued and redeemed (amount off, or a percent
  off's cap; free items and grams count 0 until the bill prices them), and
  the minutes from issue to redemption summed, and for a campaign given by
  link the sign-ups, vouchers given and used per source tag (its own or a
  placement's: `member joined` carries the campaign that held the tag,
  `voucher redeemed` the tag the voucher was taken through, both optional).
  Rates and averages are read from it, not stored.
- `lapse vouchers` (system) records as lapsed every voucher whose last day
  was the given date and that is still usable, from `lapse-calendar`. The
  cloud's dispatcher issues it hourly for the last 7 days (`lapse-vouchers`
  schedule), dates that have ended in every market: the schedule knows no
  group, so it reads "today" at the westmost market's offset (+480 for MY and
  SG alike). A repeat converges. Redemption checks the end itself, so the
  lapse records the fact; it never decides it.
- Staff find a member by phone: `show members --phone <any country code>`;
  the query layer resolves the phone through the member record's keyed
  identity to the member id, and the row comes back with the phone masked.
  By member number: `show members --member-number <n>`.
- `pos ... --at <instant>` sets the emulator's clock, so recipes drive days,
  hours and lapses.

## Segments, audience campaigns, personalisation and lift (ruling 2026-10-14)

- A segment is a rule (`define segment`), never a list: sleeping N days,
  joined within N days, visited once only, regular, lapsing regular, redeems
  vouchers, never redeems, visits an outlet, usually visits (days and hours),
  consented on a channel, and all of / any of / not. One pure function
  (`segments.ts#inSegment`) judges it, in the run process (to propose) and in
  the decider (to decide).
- `member-activity` is what the rules read: one visit per business day per
  scan at an outlet (`member identified`), by outlet, hour and weekday, and
  vouchers issued and redeemed. The `members` row counts visits by the same
  rule (`withVisitDay`) for the members page. POS bills join later as another
  consumed visit source of both; nothing else changes. `member erased` clears
  them.
- A campaign `to audience` names a segment, a control share (holdout, 0 to
  50%), personalisation bounds and the channel it would send on. `start
  campaign run` snapshots the rule; the `run-campaign` process pages the
  members, asks the `personalise` seam (rule-based adapter `rules`; an LLM
  policy is a second adapter later) and issues `issue campaign voucher` per
  member, then `advance campaign run`.
- `issue campaign voucher` re-judges the segment, then: no consent on the
  send channel is withheld `no consent`; the control group (a hash of
  campaign and member) is withheld `holdout`; a personalised benefit past the
  bounds keeps the offer as it is (`over bounds`); cap and budget as for any
  campaign. The voucher's `why` holds the run, the segment, its revision and
  the rule; `personalisation` holds the policy, its revision, the inputs and
  the reasons.
- Lift: the first visit after a campaign issued or held back a member, within
  30 days, is `visit attributed` to its arm; `campaign-results` counts
  treated, held back, and each one's visits.
- Not built: a birthday-month rule. The birthday is opaque personal data
  (T01), so a rule over it needs an exit that may reveal it (a seam adapter);
  recommended when the birthday campaign is built. Sends (WhatsApp, SMS) wait
  on the messaging seam.

## The membership programme (journeys crm.programme-tiers, tier-cashback, reward-promise-kept, cashback-claim)

- Tiers, rates, rounding and limits are data the owner publishes
  (`publish programme`, the Membership page); code names none of them. A publish
  is a whole new revision (`programme published`) and takes effect at once. It
  names the revision it was written from, so two owners never overwrite each
  other (`newer revision published`). Past revisions stay readable
  (`programme-revisions`).
- A tier is its id. A rename, a new badge or a new rate keeps it. A removed
  tier names the tier its members go to, and its id is never used again.
- What a tier gives is a list of reward rules, one per kind
  (`RewardRule`, a union by `kind`; cashback is the first). A kind is one
  variant, its line in `programme.values.ts` CASHBACK_RATE and its own event.
- Cashback is worked out in whole sen with integers
  (`programme.values.ts` cashbackSen): money paid times the rate in hundredths
  of a percent, rounded once by the programme's `rounding` (up, half up or
  down), then held to `capPerBillSen`. A higher tier never pays less than a
  lower one, so the kiosk's promise, the lowest tier's amount, is kept.
- `offer bill rewards` freezes every tier's amount with the revision, rounding
  and limit it was worked out by; `collect bill rewards` pays the frozen amount
  of the tier the member held under that revision. Nothing published later
  changes an open QR or a past bill.
- The kiosk reads the programme from the cloud at payment and quotes its
  revision (crm sends nothing down to a kiosk: it holds member identities).
  With no answer it quotes none, and the cloud uses the revision in force: any
  amount the kiosk shows or prints is the cloud's answer, never one it worked
  out itself. The cloud honours
  a replaced revision for that revision's own `collectHours` after it was
  replaced, else it uses the one in force. Offline there is no QR: the cloud
  makes the code. An outlet that trades in another currency earns nothing.
- A member's tier is worked out, never fanned out: `heldTierId` folds the tier
  last recorded through every change of the tiers since. A moved threshold
  never lowers a member. `member tier changed` is recorded as they next collect.
- Until a group's first publish its pages show the tiers of the points rules it
  set before (`former-tiers`); those earn nothing.
- Not built: cashback lots and expiry, the limit held at once, vouchers as a
  reward kind, spending cashback.

## Planned, not built (Q11.1, Q11.2, ruling 2026-10-06)

- `identify member` at the station: phone keyed, one-time code before a
  redemption, none for identification alone. A cloud call (the identity key
  needs the cloud's secret); offline, the station sells without a member and
  says the voucher cannot be used now.
- `redeem voucher` -> `voucher redeemed { memberId, voucher, receiptNumber }`,
  under the voucher money rules, declared with its own `emits` and `refuses`.
  `members.voucher.status` gains `redeemed` then, as a new event kind, not a
  column now.
- An `identification` record keyed by (receipt number, member id); the bill
  gains no field. Visits, spend and chosen bases derived from `payment
  confirmed`, `receipt printed`, `ticket served` (`consumes`, weeks 5 to 6).
- WhatsApp adapter for the one-time code seam once Meta verification lands;
  the switch is `crm-settings.channel`.
- The group's daily code budget (`crm-settings.maxCodesPerDay`, default
  2,000, a guard against SMS pumping) counts codes asked for, when `start
  sign-up` accepts the request, so sends still queued and a failing gateway
  spend it too and the day never overshoots it: the first `record sign-up code
  delivery` once it is reached emits `sign-up codes paused` once a day (the
  staff's alert, shown in the command center; later also
  WhatsApp to the manager through the WhatsApp seam, never email or an issue
  tracker), and past it `start sign-up` refuses `code budget spent` until the
  next market day. The members page notes the day's count from half the
  budget in force, as a warning from 80%, and warns while the count is at or
  past it, so raising the budget clears the warning and lowering it below the
  count shows it.
- SMS gateway failures (resilience part 7): `code-budget` also counts the
  day's attempts not delivered (`notDelivered`), which a later send does not
  clear, unlike the funnel's "Code not delivered" (sign-ups whose last send
  failed). The members page shows that count against the day's attempts while
  it is above 0, and its "Undelivered" dialog (manager only: `sign-ups` has
  no `staffReads`) lists the sign-ups whose latest failed attempt
  (`sign-ups.lastFailure`, kept after a later send) fell on today's market
  date: masked phone, time, reason, source, and whether they later got a code
  or joined. One row per sign-up, so it can count fewer than the notice. It
  lists the latest 50, then says how many more. The
  phone comes from the projection's own `identity` (the phone challenge by
  `challengeId`), joined only on a read naming `challengeId`, so the dialog
  reads each listed row by key (at most 50 reads) and a bulk read joins nothing; the challenge is swept
  after 24 h, then the row says it is no longer kept. The customer is not held: a failed send frees the phone at
  once and costs none of its per-phone code limits; the request already spent
  the daily budget.
  After every code request the join and member pages grey "Send a new code"
  behind a countdown from crm's default 30 s (a page cannot read the group's
  `resendAfterSeconds`), and each resend restarts it. While it counts, the
  page reads its own challenge's delivery every ~2 s from `code-delivery`
  (`{ challengeId, delivery: sending | sent | not delivered }`, no phone or
  reason), readable by anyone naming the unguessable challenge id
  (`publicByKey`, rate-limited per address like a public command). On `not
  delivered` it stops the count, says so under the code field and frees the
  button at once. The cloud's `resend too soon` stays the backstop: the page
  syncs its countdown to the wait it names. Known limits: the challenge id is
  per phone, so whoever asks a code for that phone can read whether its
  latest code was sent; a late outcome of an older request can show briefly.
- Per-phone code limits (Joel, 2026-10-29), which replaced 3 codes per
  rolling hour: `resendAfterSeconds` (30) between requests, refused `resend
  too soon`, only while the last code reached the phone and is unused (a
  failed send is retried at once, a used code starts a new sign-in), and while
  the last request still awaits its send (so a burst before the first send
  sends one code; a send never recorded holds the phone no longer than the
  wait; only the delivery of that request, matched by its `start sign-up`
  command id carried in `record sign-up code delivery`, frees the phone, so a
  late outcome of an older request leaves a newer one pending); at most `maxCodesPerWindow` (3) in any `codeWindowMinutes` (60)
  and `CODES_PER_PHONE_PER_DAY` (5) in any 24 hours (values.ts), refused
  `too many codes`, counting only codes that reached the phone (the
  challenge's `sentAt`), so a failed send never costs the customer a try, and
  the wait it names runs until enough sends leave the window, even under a
  lowered limit. Both
  refusals carry `retryAfterSeconds`, the real wait. The once-per-group
  `tighten-sign-up-code-limits` schedule (Joel, 2026-11-27) brings a group's stored
  code limits no looser than these defaults; an owner's later choice stands.
  Journey `crm.daily-code-budget`; the count lives in
  the `code-budget` projection.
