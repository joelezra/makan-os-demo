---
name: verify
description: "How every session checks a makan-os change the same way: the shared front door (boot, seed, sign in as any role), the flow, and the recipe format each module's VERIFY.md follows. Use before you call any change done or raise a pull request."
---

# Verify a change

Every session checks a change the same way: through the front door, as the
person who uses that part of the app, start to finish. A unit test passing is
not "working"; that role getting its job done is.

## The flow

1. **Read the front door** (below): boot, seed, sign in.
2. **Pick the module's recipe** (its `VERIFY.md`, format below) for what you
   changed. Touching more than one module? Play each one's recipe.
3. **Red, then green.** Show the flow failing (or the bug) before your change,
   and holding after it. `pnpm proof red|green <test files>` writes both logs
   for a test (tools/gate/src/proof.ts).
4. **Play that role's flow end to end** and check what "working" means for
   that role, not only that the screen loads.
5. **Every log starts with the commit sha** it ran on (`git rev-parse
   --short HEAD`; `pnpm proof` writes it for you).
6. **Record the run** so it feeds the replay library: inputs, clock and seed,
   in the shape `.claude/skills/record-replay/SKILL.md` gives. Until the
   recorder exists, keep the recipe lines, `--at` instants and seed you used
   with the log.
7. **Report** what you ran, as whom, and what it printed. Never "should
   pass". If a step cannot run where you are (no Node 24, no Android tools,
   no Docker), name it and say why.

## The front door

- **Boot**: Node 24 (`.claude/hooks/node24.sh` puts it on the path on Joel's
  Mac; in a cloud sandbox run `sh tools/cloud-setup.sh` once, which also
  installs the workspace), `pnpm install`, then `pnpm dev`. Use only the lines its banner
  prints: the address, every public page, each device emulator, the
  showroom, and the sign-in lines.
- **Seed**: `pnpm dev` seeds a local group under `.data/dev` with an owner and
  an outlet manager (remove `.data/dev` to start over). Each feature's
  recipes seed what they need: `pnpm pos <f> verify`, or copy one recipe line
  from `features/<f>/MAP.gen.md`. Test phones are `+60 12-345 xxxx`, emails
  `@example.com`.
- **Sign in as a role**:
  - owner or outlet manager in the command center: the sign-in lines the
    `pnpm dev` banner prints (they are local only);
  - kiosk or station staff: `pnpm station:web`, the demo shop's kiosk
    station on a test outlet, every seam on its emulator (the panel at the
    bottom places weights, arms scale scenarios, scans a code);
  - a member or a customer: the public pages the banner lists, in a browser,
    signed out;
  - a device: `pnpm pos seam <seam> arm|feed|read` (`pos seam scale feed 412`).
- **On Android**: `pnpm station up`, `pnpm station walk` (a screenshot per
  step), `pnpm station down`; the APK with `pnpm station apk` and
  `pnpm station apk-check`.
- **Always, besides the recipe**: `pnpm typecheck`, `pnpm vitest run <the
  tests near your change>`, `pnpm features check --static`, and
  `pnpm run secrets` and `pnpm run personal-data` when you added data.

## The recipe format

Each pillar project writes and owns the recipe for its own module, in a file
named `VERIFY.md` beside the module's code. This skill holds only the shared
front door, the flow and this format, so every recipe reads the same:

```markdown
# Verify: <module>

## Role
Who uses it and for what (a diner at the kiosk, a cook at the pass, a
stock-taker on a phone, a manager closing the day...).

## Working means
What that person must be able to get done, and what must be true after:
the numbers that must match, how fast it must be, what must never happen
(charged twice, a lost order, a wrong count).

## Steps
From the front door: which app or screen, signed in as whom, at which
width (phone, tablet, desktop). Then the flow, step by step, end to end,
as that person plays it. Name the device emulator scenarios to arm (the
failure paths, not only the happy one).

## Record
What this run must capture for replay: the commands and taps, device and
network answers, the clock (`--at` or the pinned clock), the seed, and
where the recording goes (`.claude/skills/record-replay/SKILL.md`).
```

A module with no `VERIFY.md` yet has no recipe: say so in your report, check
it as well as the front door allows, and name the role you played.
