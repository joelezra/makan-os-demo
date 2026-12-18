# Verify: reconciliation

## Role
The outlet manager who is told the next morning that a station's day does
not match (and what to do), and the owner or finance who needs every
business day checked against the cloud, the KDS and the card settlement file
before it is booked.

## Working means
- Each station's business day is compared with the cloud's copy, with what
  the KDS received and with the settlement file, and every gap is named
  exactly, with how it gets repaired (re-send, defect, not held, manager,
  settlement).
- A missing or stale tally waits until the hold ends (the next opening time),
  then is named `no tally` or `events after tally`.
- A closed gap stays on the result as closed, so a later run is matched and
  still shows what was closed.
- Never: a gap left unnamed, a day reported matched while the cloud lacks
  events the station holds.

## Steps
Today this feature is a library: it declares no command, event, projection
or page, so `pnpm pos reconciliation verify --emulator` runs nothing and
exits 1. Until the nightly run exists (`day tallied`, `day reconciled`, the
alert and the repair):
1. `pnpm vitest run features/reconciliation/domain/tests`: the spec's cases
   (fnb-pos `docs/spec/nightly-reconcile.md`) plus the tally-at-close cases.
2. When the run lands: `pnpm dev`, sign in as the outlet manager, close the
   demo shop's day, hold one kiosk offline (`pnpm pos seam cloud-link arm
   offline`), and after the next opening time the manager sees the gap; bring
   the kiosk back and the next run matches and clears the alert
   (`reconciliation.gap-repaired`).

## Record
The commit sha, the fixed event lists the tests feed `reconcileDay`, and for
a run the recipe lines, `--at` instants and the cloud-link scenarios armed.
Recordings go in `features/reconciliation/checks/fixtures/<recipe>/`
(`.claude/skills/record-replay`).

Last run: `pnpm pos reconciliation verify --emulator` at 5f38ec8, 2026-12-16:
nothing to run (0 checks, 0 recipes).
