# reconciliation

Every night each station's business day is checked against the cloud's copy of
its stream, against what the KDS received, and against the day's settlement
file, and the result names the exact gaps. A gap is repaired by the station
re-sending from its own store, which still holds every event: a live station
never deletes one (R1).

The rules and their test cases are fnb-pos `docs/spec/nightly-reconcile.md`,
approved by Joel 2026-11-06 (Qs 1-4 as recommended: keep everything on the
kiosk, reconcile at 01:00 outlet time as a per-outlet setting, no storage-low
alert unless the measurement shows the iMin filling within 5 years, alerts to
the outlet manager and settlement exceptions also to group finance). High-risk
lane (offline sync, audit trail): Joel reviews every diff.

Words: **station** (a kiosk or the KDS), **destination** (the cloud or a peer a
station delivers to), **day** (a station's range of its own stream for one
business day), **tally** (the station's own claim about its day), **gap**
(a difference the run names, with how it gets repaired: re-send, defect, not
held, manager, settlement).

Built:
- R1 as tested rules: `seams/station-event-store/port/tests/retention.ts`
  (T1.1 to T1.5, run by the emulator and the SQLite device store) and rule V11
  (T1.6, `tools/boundaries/src/removals.ts`).
- `reconcileDay` (domain/reconcile.ts), the pure comparison, with the spec's 15
  cases and two more, plus the cases that split missing sequences by whether
  the station still holds them (re-send or not held), a tally whose range does
  not start right after the previous day's end (`day not contiguous`), a
  settlement exception named by its rail, and a receipt counter the cloud holds
  on two bills (`receipt counters repeated`). Missing sequences and receipt
  counters are computed as ranges, never listed one by one.
- The revised day close (fnb-pos d7e26b01, Joel's rulings of 2026-11-07):
  the run reads the latest tally of a station-day (`close`, `day end`,
  `repair`), waits on a missing or stale tally until the hold ends (the
  outlet's next opening time) and then names `no tally` or `events after
  tally`; an event of the day before the tally that its range leaves out is
  the defect `events outside range`; the kitchen leg waits with the kiosk; the
  skip proof gives `skipped` (no legs) or the defect `skip not proven`; a
  skipped KDS day with orders sent is `kds off all day`. `runs` and
  `reconciliationInForce` decide which triggers run a day and the switch in
  force (group, outlet override).
  Tests: domain/tests/tally-at-close.test.ts.

Not built yet, and why:
- `day tallied`, `day reconciled`, the cloud run, the alert and the repair: they
  wait on the business day close (its `business day closed` is the tally's
  hook) and on station sync, which waits on pos-station-stream-epoch. Until
  then this feature is a library.
- When the hold ends (the next opening time from the outlet's trading hours,
  else the end of the next business day): the cloud run computes it once the
  hours setting lands; `reconcileDay` reads only whether it has.
- The reconcile switch as settings (`set group` and `set outlet` gain it, owner
  only): an organisation shape PR, with the close style.

A closed gap is kept on the result (`closed`) rather than among the open gaps,
so a run after a manager's closure is matched and still shows what was closed.
