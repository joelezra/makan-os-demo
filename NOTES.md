# NOTES

Shared notes for every agent and person working on makan-os. Read this first,
then `AGENTS.md` (how the repo is built and checked). This file holds the why;
the skills in `.claude/skills/` hold the how.

It holds only standing rules that apply to every change. Progress on one task
belongs in that task's board thread, and what a feature is and does belongs in
its `FEATURE.md`; neither goes here.

## How work goes out

- **Three review rounds per pull request, at most.** That counts every review
  of the PR, the no-mistakes review gate included, across all runs. If the PR
  is still not clean after the third, stop: do not start a fourth run. Report
  to Joel what is left (each open finding, and why it was not fixed). Loops
  past three rounds cost more than they save; Joel decides what happens next.
  The same cap is set for the gate in `.no-mistakes.yaml`
  (`review.max_fix_rounds: 2`: the first review plus two fix rounds, each
  reviewed again, is three) and in the "Raise a pull request" row of
  `AGENTS.md`.
- **New pull requests target `integration`; only Joel's promotions go to
  main.** A PR into integration is pushed and opened directly, with no
  no-mistakes run, and moves on CI's `check` alone, so work there keeps going
  without Joel. no-mistakes and the `attestation` check (V12) apply only to PRs
  into main, so main's gate holds when integration comes to main.
- **Merging follows the board's merge gate** (Joel's `CLAUDE.local.md`): the
  agent that raised a PR never merges it, approves its own findings or skips a
  step at a gate (V12).
- **Money, stock, prices, prizes and product journeys** go to Joel before
  merge, whatever the gate's risk rating.
- Skill: `.claude/skills/pr-flow/SKILL.md`.

## How a change is checked

- Every session checks a change the same way, through the front door and as
  the role that uses each app: skill
  `.claude/skills/verify/SKILL.md` (the shared front door, the flow and the
  recipe format). Each pillar project writes and owns its module's recipe, a
  `VERIFY.md` beside the module's code, in that format.

## Record and replay

Goal: turn slow end-to-end runs into fast replays of recorded runs (the
Addy Osmani example: about an hour of tests down to about 10 seconds). We have
no live data yet, so every verification run, demo and rehearsal is a source of
recordings. Plan: `docs/testing/record-replay.md`. Skill:
`.claude/skills/record-replay/SKILL.md`.

The rules, briefly:

1. **Record inputs, not results.** Commands and taps, orders, stock counts,
   device and network answers, and the clock. Expected results live in their
   own files beside the recording, so when the flow changes we re-approve the
   expected results and keep the recording.
2. **Every recording carries a schema version.** Only a change to the shape
   of an input needs a small upgrade step; otherwise an old recording replays
   through new code as it is.
3. **Fixtures sit next to the module's tests** (`fixtures/` in the feature or
   seam). Large files go in Git LFS or cloud storage, with a pointer in the
   repo.
4. **No real personal data or card data in a committed recording.** Phones,
   emails and names are replaced with test values (`+60 12-345 xxxx`,
   `@example.com`); of a card, only its type and last 4 digits, as everywhere
   (M4). The leak checks run on fixtures like any other file.
