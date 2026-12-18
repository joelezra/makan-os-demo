# template

The feature `pnpm features new <name>` copies. It is compiled, linted and
tested by the shells like every feature, so it cannot rot, and it is never
registered: `pnpm features gen` skips the `_template` folder.

What it shows, smallest first:

- `domain/` - one command (`add to template tally`), one event, one
  projection, the decider that refuses `tally full`, and the manifest that
  ties them together. `index.ts` is the surface's entry: other surfaces and
  features import it and `values.ts` (routes and other values a page reads
  without zod), nothing else.
- `domain/tests/` - the decider and projection tests every feature carries.
- `checks/` - the checks `pos <name> verify` runs against a target (typed by
  the manifest, coverage observed) and the recipes it runs on a fresh
  emulator; `index.ts` is the entry the CLI composes.
- `ui/` - a page per route of `values.ts`, bound in `index.ts` (the entry
  the command center composes), with the feature's words in `strings.ts`.
  A feature with pages adds `e2e/` journeys (Playwright, 360 px and desktop).

Replace this text with what the feature is for: who uses it, the words of
its domain, and the decisions behind it. `MAP.gen.md` beside it lists what
the code declares; this file holds what code cannot say.
