# Verify: business-day

## Role
An outlet manager (or an owner, or an operations manager) who closes the
outlet's business day from the command center at the end of trading, reopens
it with a reason when a late customer turns up, and sets whether the outlet's
day closes by hand or by itself. The stations (kiosks, cashier, KDS) are the
second role: each keeps its own day, offline, and stops selling while it is
closed.

## Working means
- A manager's close stops every station of the outlet selling, and a reopen
  lets them sell again on the same business day, with the receipt counter
  carrying on.
- A day nobody closes closes itself at the auto-close time on every station,
  with no network, and the next sale belongs to the next day.
- No close or reopen is possible at an outlet on fixed close; an outlet
  manager cannot change the close style.
- A payment open at the close finishes first; then each kiosk settles its
  card terminal once for the day, never twice by itself.
- Never: a sale dated to a closed or ended day, a close that closes the next
  day, a station that stops selling because the cloud is down.
- Later (journeys not proven yet): the close slip with the five amounts
  (`business-day.close-slip`), the tally at close, trading hours, close over
  the shop LAN.

## Steps
1. Front door: `pnpm dev`, then sign in as the outlet manager from the banner
   lines. Stations: `pnpm station:web` (the demo shop's kiosk u1 on a test
   outlet).
2. Every recipe at once, on a fresh emulator:
   `pnpm pos business-day verify --emulator`. It plays, in order:
   - a manager closes the day with a reason, the stations stop selling, a
     reopen sells again, and midnight opens the next day;
   - a day nobody closed closes itself at midnight on every station
     (`business-day.auto-close`);
   - the close style, flexible by default, set by an owner or an operations
     manager only, with an outlet override (`business-day.close-style`);
   - a payment open at the close finishes first, then the kiosk settles its
     card terminal once (`business-day.terminal-settled-at-close`).
3. Failure paths to arm by hand on the card terminal emulator while closing:
   `pnpm pos seam card-terminal arm timeout`, then `late-answer`, then
   `terminal-offline`: the kiosk records the settlement as not settled or
   unknown, and never sends it twice by itself (the close slip that will
   show it is not built yet).
4. One recipe line at a time: copy it from `MAP.gen.md` ("Drive it by hand"),
   keeping its `--at` instant.

## Record
For each run keep, with the log: the commit sha (first line), the recipe
lines exactly as run, every `--at` instant, the card terminal scenarios armed
in order, and the seed (the recipe's own `set-brand`/`set-outlet` lines; no
other seed). Until the recorder exists (`.claude/skills/record-replay`), the
log and these inputs go in `features/business-day/checks/fixtures/<recipe>/`.

Last run: `pnpm pos business-day verify --emulator` at 5f38ec8, 2026-12-16:
2 checks and 4 recipes passed, nothing unexercised.
