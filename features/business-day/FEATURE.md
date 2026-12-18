# business-day

An outlet's business day, by fnb-pos `docs/spec/business-day-close.md`
(merged d7e26b01). A manager closes it by hand from the command center and may
reopen it with a reason. Each station stops selling while it is closed. Each
station closes the day itself at the auto-close time (the outlet's
`reportingHour`, default 00:00) and opens the next, with no network.
MAP.gen.md lists what the code declares.

Built: the manager's close and reopen with reasons, the station's day from
its own stream, the closed-day refusal, the auto-close, close style (fixed or
flexible) and the drafts ended at a close (bill-and-receipt's station
reaction). Later slices: trading hours (a close at or after the closing time
needs no reason), the tally at close, the closed screen, orders read from a
peer over the shop LAN, and the stations' answers in the cloud's `business-day-answers` rows once station sync lands.

## Words

- **Business day**: labelled by the date its window opened (B2). It ends at
  the auto-close time, closed or not, and an ended day takes no event (B8).
- **Closed**: sales stopped, by a manager's order or at the auto-close time.
  A closed day can be reopened until it ends; an ended day cannot.
- **Order**: a manager's close or reopen, an event on the group's cloud
  stream. A station answers each one once: it applies it, or records
  `business day order ignored` with why (B12).

## Decisions

- The manager's orders are decided in the cloud, against the outlet's day by
  the cloud's clock. A close names the day it closes, so a late one never
  closes the next day. Each day is dated by the auto-close time in force for
  it (B3): `business-day-reporting-hours` keeps each change of an outlet's
  `reportingHour` with when it was made, and an edit takes effect from the
  next business day. An edit at 23:59:50 on 12 Nov from 00:00 to 04:00 leaves
  12 Nov ending at midnight and makes 13 Nov end at 04:00 on 14 Nov. Stations
  still date their days by the hour their binding holds; the pending values of
  B3 come with the binding.
- No trading hours are saved yet, so a day has no closing time and every close
  needs a reason (B14, Joel's Q6). Every reopen needs one.
- Close style (B15) is organisation's `closings`: the outlet's own style, else
  the group's, else flexible. While the style in force for the outlet and day
  is fixed, close and reopen are refused `close style fixed`. A change takes
  effect from the next business day, as the reporting hour does (B3). Only the
  owner sets it; a manager is refused `owner only`.
- A station keeps its day from its own stream (`open-business-day`), not from the clock
  at each call. The runtime runs the day steps before every command and at
  boot, through the contract's `StationDayJoin` (this feature's `stationDay`),
  so no shell names them. The steps are: open the first day, close and end the
  day at its end, then answer each order not yet answered, in cloud order.
  While nobody taps the kiosk, the app runs the same steps on two timers
  (`keepDayRunning`, packages/station runtime): a 30 s order poll and a timer
  at the open day's end. A manager's 22:00 close reaches an idle kiosk within
  30 s and is recorded as the manager's (7.35 i).
- A backlog longer than one round of 100 steps carries on at the next round
  (the next command, the poll or the day-end timer), never thrown.
- An order the station holds but cannot take (given by no manager, or not
  parsing) is answered `business day order ignored` (`not from a manager`,
  `unreadable`), never thrown, so one bad order never stops sales. No alert is
  raised yet: the station has no alert channel; the manager alerts slice adds
  one.
- An order naming another outlet is ignored `another outlet`: the outlet is in
  the `apply business day order` body and checked, whatever the replica handed
  over.
- The open day reads every test epoch (`trading: 'every epoch'`): a wipe of a
  test outlet never reopens a day the station closed (M6).
- An order seen first after its day ended is ignored as `another day` (spec
  7.13, 7.35): the station rolls the day before it reads orders, as at a boot.
  Online, the 30 s order poll sees an order long before then. `another day`
  is for an earlier day only: an order for a later day than the open one (the
  station's clock behind the cloud's) waits, unanswered, until the station
  opens that day, then applies. A refinement of the spec for Joel to confirm.
  It is held while the cloud still holds the order: nothing is appended for it,
  so the station's cursor stays below it, and a rebooted station whose replica
  is rebuilt from the cloud answers it at the roll. The order itself is durable
  only in the cloud until station sync keeps the station's copy.
- The day steps ask the replica only for this outlet's orders after the highest
  the station has answered (`cursorOf`). The in-memory replica (`heldReplica`:
  the laptop app, the CLI, tests) keeps the cloud's events by kind and outlet in
  sequence order and finds the first by binary search, so a day step examines
  the same few events however much the station holds; the CLI pulls only the
  group-stream events appended since its last read. A view of the cloud's
  events (the menu) is still rebuilt from every held event at each read.
- A station never refuses an order. `superseded` compares with the highest
  order seen for the day, applied or ignored (section 2, test 7.38). The
  cloud-only read never hands over an order below the cursor, so `superseded`
  is reached only by orders read from peers (B11).
- A station command declares `whenClosed`. The default is `refused`, so a new
  sale command forgotten in review is refused on a closed day. The day steps
  and `end draft` run.
- `business day opened` carries `previous.lastSequence`, the last sequence of
  the station's stream before it, from the executor's stream head row. It is
  the input of nightly reconciliation's skip proof.
