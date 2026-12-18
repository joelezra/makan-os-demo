# Record and replay

Status: plan, December 2026. Nothing here is built yet; this file says what to
build and in which order. The short rules are in `NOTES.md`; the how-to for a
session is `.claude/skills/record-replay/SKILL.md`.

## Why

Addy Osmani described taking a test cycle of about an hour down to about 10
seconds by replaying recorded data instead of driving the real thing each
time. makan-os has no live trading data yet. So we record every run we already
make (recipes, browser tests, station walks, the Friday 18 December SC Group
demo, the Sunday 20 December TRX rehearsal) and replay those recordings in
tests. The more we run, the more we can replay.

Joel's worry: our flow is not 100% right yet, so a recording of a wrong flow
could need repairing later. The answer is in how we record.

## The rules

### 1. Record inputs, not results

A recording holds what went **into** the system:

- each command with its body and actor (a tap on the kiosk, a `pos` line, an
  order, a stock count);
- each answer a seam gave (scale reading, scanner code, card terminal answer,
  printer status, cloud link answer, peer message);
- the clock at every step;
- the random source (a seed, or the bytes drawn).

What came **out** (events, projection rows, printed documents, refusals) goes
in a separate file of expected results beside it. When the flow changes on
purpose, we re-approve the expected results and keep the recording. A
recording only goes stale when the shape of an input changes (rule 2).

makan-os is event sourced, which makes this natural: a station decides every
command in one place (`StationExecutor.execute(kind, body, actor, commandId)`
in `packages/station/src/runtime/executor.ts`), against its own event store,
and every event already carries its `commandId` and `eventTime`.

### 2. Every recording carries a schema version

`meta.json` holds `schemaVersion`. Replay refuses a version it does not know.

- A change to the code behind a command: no upgrade. The old recording
  replays through the new code, and only the expected results may need
  re-approving.
- A change to the shape of an input (a command renamed, a body field added or
  removed, a seam answer reshaped): add one small upgrade step,
  `upgrades/v<n>-to-v<n+1>.ts`, a pure function over one input line. Replay
  runs the steps in order.
- A recording of a flow that was simply wrong (staff did something only a
  broken screen allowed): mark it `retired` in `meta.json` with the reason.
  Never hand-edit the inputs to make it pass; that hides what really happened.

### 3. Where recordings live

Next to the tests of the module they drive:

```
features/<f>/checks/fixtures/<recording>/      a feature's (a sale, a KDS bump, a WMS count)
seams/<s>/port/tests/fixtures/<recording>/     a device's answers (scale, card terminal)
packages/command-center/e2e/fixtures/<spec>/   a browser test's network answers (HAR)
```

Each recording folder:

```
meta.json        schemaVersion, source (recipe, demo, rehearsal), build sha, station, trading mode, seed, status
inputs.jsonl     one input per line, in order, each with its clock reading
expected.json    the approved results: event kinds per command, chosen rows, refusals
```

Ids differ from run to run unless the seed is replayed too, so `expected.json`
compares event kinds, payload fields and rows, and maps ids by order.

Anything over about 1 MB (a long rehearsal, a HAR with images, video) goes in
Git LFS or cloud storage, with a pointer file in the folder. The repo has no
`.gitattributes` yet; add the LFS rule in the PR that commits the first large
file.

### 4. No real personal or card data

The leak checks (`pnpm run secrets`, `pnpm run personal-data`) run on fixtures
like any other file, and they should. A recording from a real person is
scrubbed before it is committed: phones become `+60 12-345 xxxx` test values,
emails `@example.com`, names made up. Of a card, only its type and last 4
digits are ever kept (M4), so a card terminal answer is recorded already cut
down to that. The scrub step is part of the recorder, not a manual job.

## What replay needs, and what the repo has today

Replay is fast only when nothing waits on real time, real randomness or a real
network. Three things make that possible:

1. a clock the test can set and step;
2. a seeded (or recorded) random source;
3. a swappable IO layer, so device and network answers come from the
   recording.

### What already exists

- **Clock, injectable** at the station (`boot.ts` start option `clock`) and
  the cloud (`main.ts` config `clock`). Contracts and domain code may not read
  `Date`, timers or `Math.random` at all (rule E01).
- **Random, injectable** at the station: `start.random` feeds
  `stationIds` (`runtime/ids.ts`).
- **IO, swappable**: every seam has an emulator scripted per scenario
  (`seams/*/emulator`), and `pnpm pos seam <seam> arm|feed|read` drives them.
  The cloud link and peer transport are seams too.
- **Recipes are already recorded inputs**: `pnpm pos <f> verify` runs `pos`
  lines with `--at` instants (`packages/cli/src/kit.ts` `onClock`), and each
  step's expectation (`events`, `row`, `noRow`, refusals) sits beside it.
- **Browser tests pin the page clock** (`packages/command-center/e2e/time.ts`
  `pinClock`) and can hold back a server answer to act out a slow network.
- **Proof logs**: `pnpm proof red|green` already writes a red and a green
  test log that start with the commit sha (tools/gate/src/proof.ts); a replay
  log should start the same way.
- **Test trading mode**: a station's test epoch keeps rehearsal events apart
  from live ones and lets them be forgotten later (`forget`, V11).

### Gaps by module, smallest first step first

| Module | Gaps | Smallest first step |
|---|---|---|
| POS and kiosk (station app: `bill-and-receipt`, `menu-catalogue`, `token-pool`, `crm` station screens) | Nothing records the commands `execute` receives or the answers seams give. Some runtime timers use the real `setTimeout`/`setInterval` (`runtime/keep-day.ts`, `runtime/peers.ts`, `runtime/effects.ts`); `boot.ts` takes `after` and `wait` for some, not all. Screens read `Date.now()` directly (`bill-and-receipt/station/member.tsx`, `member-vouchers.ts`, `member-lookup.ts`). | A recorder that wraps `execute` and the effect adapters (`effectAdapters` in `boot.ts`) and writes `inputs.jsonl`, off unless a start option turns it on. Then one replay test that boots the executor on the in-memory store with the recorded clock and seed and compares to `expected.json`. |
| KDS (`kitchen-display`) | The station board reads `Date.now()` for its double-tap window and ages (`station/board.tsx`); demo order ids use `Date.now()` (`station/demo-orders.ts`). | Give the board the station's clock instead of `Date.now()`, so a replay can step through a service in seconds. |
| WMS (`wms`, decided in the cloud) | The cloud mints ids from `crypto.getRandomValues` directly (`packages/cloud/src/ids.ts`), and the store uses `randomUUID` (`store/pg-store.ts`), so ids differ each run. | Save each `pnpm pos wms verify` run's lines and answers as a recording, comparing by event kind and row, ids mapped by order. Later, pass a random source into `idMinter` as the station already does. |
| Sites and the command center app (pages, customer ordering site) | Page clock pinned, but API answers are not recorded. | Record one Playwright spec's API answers with `routeFromHAR` (`update: true`), commit the HAR under `e2e/fixtures/`, replay it with `update: false`. |
| Cloud (behind all of the above) | Clock injectable; random not (`ids.ts`, `pg-store.ts`, `auth/staff-accounts.ts`). | A `random` config option for `idMinter`, mirroring `stationIds`. |
| Recipes (`packages/cli/src/recipe-run.ts`) | `{phone}` values come from `crypto.getRandomValues`, unlike `e2e/drive.ts`, which seeds them (`KITCHEN_SEED`). | Seed recipe phones the same way, so a recipe run is repeatable. |
| Card terminal (`seams/card-terminal/device/x990-usb.ts`) | The real device's answers and timings are the most valuable thing to record, and the riskiest (card data). | Record answers only through the scrubbing recorder, cut to card type and last 4 digits, never raw device bytes. |
| Kiosk game | Not in this repo. | Joel to say where it lives; plan it there with the same rules. |

## The demo and the rehearsal as first recordings

This PR changes no runtime behaviour, so nothing records on its own yet.

**Friday 18 December, SC Group demo.** The recorder will not be built by then.
What can be captured without code: run the stations in test trading mode on a
fresh test epoch, with the cloud link on, so every event (with its command id,
actor and event time) reaches the cloud copy. Afterwards, export that test
epoch's events. That is a set of results, not inputs, but it gives the real
order and timing of a run, and it is the first `expected.json` to aim at.

**Sunday 20 December, TRX rehearsal.** The same, plus the recorder if its PR
has merged by then. To switch on: the recorder's start option on each station,
test trading mode with a new epoch, cloud link on, and someone noting the
wall-clock time of anything that happened off the screens (a power cut, a
terminal swap), since those are inputs too.

## Order of work

1. This PR: the rules, the skills, the review limit.
2. Recorder around `execute` and the effect adapters, off by default, with
   the scrub step. Replay test for one kiosk sale.
3. KDS board on the station clock; recipe phones seeded.
4. Cloud random source; WMS recordings from recipe runs.
5. HAR recording for one command-center spec.
6. Record the rehearsal; turn its inputs into fixtures; approve its expected
   results with Joel.
