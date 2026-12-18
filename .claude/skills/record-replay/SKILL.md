---
name: record-replay
description: How to capture a makan-os run (commands, device and network answers, clock, seed) as a versioned recording, and how to replay it and re-approve its expected results. Use when adding a fixture from a recipe run, demo or rehearsal, or when a flow change breaks a replay.
---

# Record and replay

The plan, with what exists and what is missing per module, is
`docs/testing/record-replay.md`. Read it first: the recorder and the replay
runner are not built yet, so until they are, this skill is the shape every
recording must follow.

The nearest pieces that exist today: each seam's emulator scenarios
(`pnpm pos seam <seam> arm|feed|read`, `pnpm pos <f> drill`), recipes with
`--at` instants, and `pnpm proof` red and green logs.

## A recording

One folder next to the tests of the module it drives
(`features/<f>/checks/fixtures/<name>/`, `seams/<s>/port/tests/fixtures/<name>/`,
`packages/command-center/e2e/fixtures/<spec>/`):

- `meta.json`: `schemaVersion`, `source` (recipe, demo, rehearsal, walk),
  build sha, station, trading mode and test epoch, `seed`, `status`
  (`active` or `retired` with a reason).
- `inputs.jsonl`: one input per line, in order, each with `at` (the clock):
  a command (`kind`, `body`, `actor`, `commandId`), a seam answer (`seam`,
  `call`, `answer`), or a random draw.
- `expected.json`: the approved results (event kinds and payload fields per
  command, chosen projection rows, refusals, printed documents). Ids are
  matched by order, not by value.

Over about 1 MB: Git LFS or cloud storage, with a pointer file in the folder.

## Capturing

1. Inputs only. Never record events or rows as inputs; they are results.
2. Pin or record the clock and the seed. A run that read real time or
   unseeded randomness is not a recording.
3. Scrub before committing: phones to `+60 12-345 xxxx` test values, emails to
   `@example.com`, made-up names; of a card, only type and last 4 digits (M4).
   Run `pnpm run personal-data` and `pnpm run secrets` on the folder.
4. Write `expected.json` from the run, then read it: approve only what the
   flow is meant to do. If the run shows a bug, record it anyway and say so in
   `meta.json`; do not approve the bug.

## Replaying

Boot the module with the recorded clock (station `boot.ts` `clock`, cloud
`main.ts` `clock`), the recorded seed (station `random`), and every seam on
its emulator scripted with the recorded answers; send each input in order;
compare to `expected.json`. No real timers, no network, no UI.

## When the flow changes

- Code behind a command changed: replay the old recording through the new
  code. If only results differ and the new results are right, re-approve
  `expected.json` in the same PR and say so. Money, stock, prices, prizes and
  journeys: Joel approves (see `.claude/skills/pr-flow/SKILL.md`).
- The shape of an input changed: bump `schemaVersion` and add one upgrade
  step, a pure function over one input line. Never rewrite old recordings by
  hand.
- The recorded flow itself was wrong: set `status: retired` with the reason.
  Do not edit the inputs to make it pass.
