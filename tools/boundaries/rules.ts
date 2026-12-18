/**
 * The rule table: one row per rule an agent must follow, with every engine
 * that catches it and that engine's probe, the smallest file or test that
 * breaks it. The dependency-cruiser rules and the ESLint zones below are the
 * engines' input, keyed by the same ids, so a rule cannot exist in prose only.
 *
 * One rule, one id, however many engines print it: a rule with a second check
 * has a second way in, not a second rule (UI reaching the cloud, R08, is a
 * path for dependency-cruiser and an `import type` for ESLint). The id's
 * letter is the section it sits in, the engine that catches it first.
 * AGENTS.md carries the rows INLINE_RULES names and points at this file for
 * the rest.
 *
 * Probes live in probes/repo/, a miniature of the repository; line 1 of each
 * file is `// probe: <ids>` or `// probe: none`. src/probes.test.ts runs the
 * real dependency-cruiser config and these zones over it and asserts each
 * engine-checked rule fires on its probe and nothing fires on a `none` file.
 * A tsc row's probe holds `@ts-expect-error <id>` (an unused one is TS2578).
 * A features-check row is `pnpm features check` (tools/features), run over
 * the same probe tree.
 * A playwright row's probe is the journey that replays it in `pnpm e2e`.
 *
 * Feature and seam paths come from tools/features/layout.json: each surface's
 * entries and the surfaces it may import become R01 and R18 below.
 */
import type { Linter } from 'eslint';
import { layout } from '@makan/features-tool/layout';

export type Enforcer = 'depcruise' | 'eslint' | 'tsc' | 'features-check' | 'vitest' | 'playwright' | 'judgment';

type RuleCheck =
  | {
      readonly enforcer: Exclude<Enforcer, 'judgment'>;
      readonly probe: string;
    }
  | {
      readonly enforcer: 'judgment';
      readonly why: string;
    };

export interface RuleRow {
  readonly id: string;
  /** One imperative sentence. */
  readonly rule: string;
  readonly fix: string;
  /** Every engine that catches the rule, each with its own probe: more than one means more than one way in. */
  readonly checks: readonly RuleCheck[];
  /** The past mistake the row replays. */
  readonly replays: string;
}

const P = 'tools/boundaries/probes/repo/';

export const rules = [
  // import paths: dependency-cruiser
  { id: 'R01', rule: "Code reaches a feature or a seam, or another surface of its own, only through that surface's entry (tools/features/layout.json: domain/index.ts, domain/values.ts, checks/*.check.ts, ui/index.ts; a seam's port index.ts and station.ts, its emulator and adapters index.ts).", fix: "import the surface's entry (the file tools/features/layout.json lists for it) and export from that entry what you need.", checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-b/domain/deep-import.ts` }], replays: 'ADR 0005 B.6; a picomatch-derived from.path leaves $1 empty' },
  { id: 'R02', rule: 'contracts and domain code (the domain shell, features/*/domain, seams/*/port) import only zod, @noble/hashes and libphonenumber-js from npm (tests may import their runner).', fix: 'do the work in a shell, a seam adapter or a process manager and hand the domain its result as a value; domain code takes only zod, @noble/hashes and libphonenumber-js from npm.', checks: [{ enforcer: 'depcruise', probe: `${P}packages/domain/src/imports-vitest.ts` }], replays: 'ce00842: bare package names never matched pnpm paths' },
  { id: 'R03', rule: 'Domain code imports only contracts and domain code from the workspace.', fix: "move the shared value into @makan/contracts or a feature's domain, or move the work out to the shell that composes the domain.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/domain/src/imports-emulators.ts` }], replays: 'ADR 0011 D1' },
  { id: 'R04', rule: 'contracts imports nothing else from the workspace.', fix: 'keep contracts knowing no feature: move the code that needs the workspace into the domain or a shell, and pass contracts only values.', checks: [{ enforcer: 'depcruise', probe: `${P}packages/contracts/src/imports-domain.ts` }], replays: 'kit knows no feature' },
  { id: 'R05', rule: 'contracts and domain code import no node: builtins.', fix: "take time from the command's issuedAt, ids from recordIdOf(command.commandId), and anything else from a seam port the shell composes.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/domain/src/imports-fs.ts` }], replays: 'ids and randomness come from the shell' },
  { id: 'R06', rule: "Only a seam adapter reaches the network: seams/*/adapters and the packages/hardware-android slot import an HTTP client or an external SDK, and they, the cloud link's HTTPS adapter (seams/cloud-link/device/index.ts, the one station file that calls out), command-center/src/kit/api.ts and cli/src/targets/cloud.ts call fetch (bare or globalThis.fetch); tests, checks, emulators, the browser tests (they use the Playwright `request` fixture) and every feature surface included.", fix: "call the network from a seam adapter (seams/<seam>/adapters) behind its port, from packages/command-center/src/kit/api.ts in the UI, or with Playwright's request fixture in a browser test.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/cloud/src/http/uses-ky.ts` }, { enforcer: 'eslint', probe: `${P}packages/cloud/src/http/calls-fetch.ts` }], replays: 'proposal s6; review L10: every SDK probe was an unresolved bare name; phase 2 review M4: the browser-node zone had no fetch ban' },
  { id: 'R07', rule: 'Emulators (packages/emulators, seams/*/emulator) import no SDK, database, clock, network or UI library.', fix: "keep the emulator in memory, its answers scripted per scenario (seams/_template/emulator), and leave the SDK to the seam's adapters.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/emulators/src/imports-postgres.ts` }], replays: 'the emulator is the test default' },
  { id: 'R08', rule: "UI code (command-center, features/*/ui) reaches @makan/cloud only from its package root and only as types (`import type`: no value, dynamic or re-export import), and its store, runtime, processes, adapters and auth not even as a type.", fix: "write `import type` for anything used only as a type; take @makan/cloud only that way and from its package root (`import type { ... } from '@makan/cloud'`), never its store, runtime, processes, adapters or auth, and reach the cloud at run time through packages/command-center/src/kit/api.ts.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/command-center/src/imports-store-type.ts` }, { enforcer: 'depcruise', probe: `${P}packages/command-center/src/loads-cloud.ts` }, { enforcer: 'eslint', probe: `${P}packages/command-center/src/imports-cloud-runtime.ts` }], replays: 'UI imports cloud types only; review N2: a dynamic import passed the ESLint half' },
  { id: 'R09', rule: 'Only the cloud store, main.ts and the store contract test read the identity-key secret or the bearer code key secret (CARD_CODE_KEY_SECRET).', fix: 'read the key only in packages/cloud/src/store or main.ts, and hand the rest of the cloud what the store computes with it.', checks: [{ enforcer: 'depcruise', probe: `${P}packages/cloud/src/http/reads-key.ts` }], replays: 'kit/record.ts HMAC secret' },
  { id: 'R12', rule: "reveal() (@makan/contracts/reveal) is used only at an exit: seam adapters and emulators, the cloud store and tests import it; contracts, domain code and cloud http, runtime, processes and auth never reach it, not even through another module; and neither it nor the identity key nor the bearer code key is ever re-exported, since an exit uses them and does not pass them on.", fix: 'call reveal() in a seam adapter, an emulator or the cloud store, where the value leaves; pass Personal<T> everywhere else, and re-export neither reveal() nor a key.', checks: [{ enforcer: 'depcruise', probe: `${P}packages/cloud/src/reveals.ts` }, { enforcer: 'depcruise', probe: `${P}packages/cloud/src/http/uses-exit.ts` }, { enforcer: 'vitest', probe: `${P}packages/cloud/src/store/exit.ts` }], replays: 'personal data past the single exit; review M6: a re-export inside the store laundered reveal past the import ban, and R09 with it' },
  { id: 'R13', rule: 'Every import resolves.', fix: "correct the path or the package name, add the module to its package's `exports` map, or add the package to the importing package's package.json and run `pnpm install`.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/domain/src/unresolvable.ts` }], replays: 'a deep import an exports map refuses' },
  { id: 'R14', rule: 'No cycle of value imports.', fix: 'move what both files need into a third module they each import, or make one of the imports `import type`.', checks: [{ enforcer: 'depcruise', probe: `${P}packages/domain/src/cycle-a.ts` }], replays: "unit 1: a runtime cycle in the first feature (reading 'nullable')" },
  { id: 'R17', rule: 'A shell (packages/*) imports feature and seam code only from its generated compositions (layout.json `compose`: src/*.gen.ts, e2e/routes.gen.ts); the CLI and the cloud learn features from the registry.', fix: "run `pnpm features gen` and take the feature or seam from the shell's generated src/*.gen.ts, or from the registry (@makan/domain) at run time.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/cloud/src/http/names-feature.ts` }], replays: 'rate-limit.ts and queries.ts named a feature, main.ts held the adapter map; CLI standard s2 (was R11)' },
  { id: 'R18', rule: 'A surface imports only the surfaces of its root layout.json lets it (`mayImport`): cloud and checks never import ui, domain imports no other surface, a seam port imports neither its emulator nor its adapters.', fix: "move the shared code to a surface both may import (tools/features/layout.json `mayImport`), usually the feature's domain/values.ts.", checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-a/cloud/imports-ui.ts` }], replays: 'decision 1: cloud never imports ui' },
  { id: 'R19', rule: "A seam's emulator and adapters are reached only by the shell that composes them (its generated src/seams.gen.ts) and by tests.", fix: "take the adapter from the shell's generated src/seams.gen.ts (`pnpm features gen`), and type against the seam's port.", checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-a/cloud/uses-emulator.ts` }], replays: 'main.ts picked the emulator or the SMS adapter by hand' },
  { id: 'R20', rule: "A feature's values modules (domain/values.ts, domain/*.values.ts) and @makan/contracts/client (with the market table it re-exports, contracts/src/market.ts) import nothing by value but libphonenumber-js/min, @makan/contracts/client, the market table and values modules: the page bundles them.", fix: 'keep the values module to plain values: move zod schemas and logic to domain/index.ts and import them from there.', checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-b/domain/values.ts` }], replays: "command-center config.ts and phone.ts copied a feature's facts because importing them pulled zod into the bundle" },
  { id: 'R21', rule: "A feature's pages (ui) take values from its domain only through its values modules; anything else of the domain they import as `import type`: the bundle holds no zod.", fix: "import the value from the feature's domain/values.ts (or a *.values.ts it re-exports), and anything else of the domain as `import type`.", checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-a/ui/value-from-index.ts` }], replays: "command-center copied a feature's settings and phone parser (config.ts, phone.ts) to keep zod out of the page" },
  { id: 'R22', rule: 'Only `pnpm dev` (packages/command-center/e2e/dev.ts, through e2e/showroom.ts) and tests reach the showroom (tools/showroom): no deployed graph (the cloud, the command center, a feature, a seam) can serve it.', fix: 'mount the showroom only from packages/command-center/e2e/showroom.ts, which `pnpm dev` runs.', checks: [{ enforcer: 'depcruise', probe: `${P}packages/cloud/src/http/mounts-showroom.ts` }, { enforcer: 'depcruise', probe: `${P}features/probe-a/ui/imports-showroom.ts` }], replays: 'the showroom runs recipes and must never be reachable from a production build against real data' },
  { id: 'R23', rule: "The showroom's server (tools/showroom/src) imports nothing of the workspace: it reads catalogs and evidence and is handed what it runs, so it lifts into another project unchanged.", fix: 'have the caller (packages/command-center/e2e/showroom.ts) pass the showroom what it runs as a value, never an import.', checks: [{ enforcer: 'depcruise', probe: `${P}tools/showroom/src/imports-domain.ts` }], replays: 'the showroom is the first renderer of a contract the kitchen reads for every project' },
  { id: 'R24', rule: "Only the command center's kit (packages/command-center/src/kit) and its vite.config.ts import radix-ui, tailwindcss, @tailwindcss/* or class-variance-authority: a page composes the kit, it never draws with the primitives.", fix: 'compose a component of @makan/command-center/kit; add a look the kit lacks to packages/command-center/src/kit.', checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-a/ui/imports-radix.ts` }], replays: 'design 2026-10-15: one look across features; a page that imports Radix or Tailwind draws outside the MIX tokens' },
  { id: 'R25', rule: 'Station code (packages/station, features/*/station, seams/*/device) imports nothing from the cloud package: a station decides offline, against its own event store.', fix: 'decide on the station against its own event store, and reach the cloud through the cloud-link seam (seams/cloud-link).', checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-a/station/imports-cloud.ts` }], replays: 'RATIONALE 3.2 (pos architecture 2026-11-06): the R08 rule for stations' },
  { id: 'R26', rule: "Only the station kit (packages/station/src/kit) imports react-native or react-native-web: a station screen composes the kit, whose root frame frames every screen.", fix: 'compose @makan/station/kit; add a view the kit lacks to packages/station/src/kit.', checks: [{ enforcer: 'depcruise', probe: `${P}features/probe-a/station/imports-react-native.ts` }], replays: 'RATIONALE 3.2 and 3.4: the E07/R24 rule for stations; a screen drawing its own frame could leave out what every screen shares' },
  { id: 'R27', rule: "Only a seam's device adapters (seams/*/device) import packages/hardware-android: the Kotlin modules are reached through a seam, never by a screen or the runtime.", fix: "reach the hardware through a seam's device adapter (seams/<seam>/device, `pnpm features new-seam <name>`) and use its port.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/station/src/imports-hardware.ts` }], replays: 'RATIONALE 3.2: hardware only through seams (CLAUDE.local.md hardware rule)' },
  { id: 'R28', rule: "The installed station app's entry (packages/station/src/station-entry.tsx, Metro's `#entry` in a normal Android build) never reaches the demo shop, its LAN and cloud, the sample data, the fault switches, the test driver or the demo entry, not even through another module: only the demo entry (demo-entry.tsx: the laptop browser and a demo kiosk build) and tests reach them.", fix: "keep the demo shop, its LAN and cloud, the sample data, the fault switches and the test driver behind packages/station/src/demo-entry.tsx; the installed entry builds its station from the bundled EXPO_PUBLIC_STATION_* values (bundledStation) or shows the set-up screen.", checks: [{ enforcer: 'depcruise', probe: `${P}packages/station/src/station-entry.tsx` }], replays: 'audit STN-01 (23 Nov 2026): every installed APK booted as the demo shop u1 on a test outlet' },

  // ambient globals: ESLint, one block per zone
  { id: 'E01', rule: 'contracts and domain code use no Date, fetch, crypto, process, timers, performance, console or Math.random, bare or through globalThis.', fix: "time comes from the command's issuedAt, ids from recordIdOf(command.commandId), codes and randomness from a seam adapter, settings from the feature's settings events, and timeouts and network from the dispatcher or a process manager that calls a seam.", checks: [{ enforcer: 'eslint', probe: `${P}packages/domain/src/uses-date.ts` }], replays: 'ce00842: a later no-restricted-globals block replaced this one' },
  { id: 'E02', rule: 'A switch in contracts or domain code covers every member of its union.', fix: 'add a case for every member of the union, so a new member fails here instead of falling through.', checks: [{ enforcer: 'eslint', probe: `${P}packages/domain/src/non-exhaustive.ts` }], replays: 'projection apply over every consumed kind' },
  { id: 'E04', rule: 'No console, globalThis.console or process.stdout/stderr anywhere in cloud/src except main.ts, nor in features/*/cloud.', fix: 'return what happened in the answer or an event; only packages/cloud/src/main.ts writes to the console.', checks: [{ enforcer: 'eslint', probe: `${P}packages/cloud/src/http/logs.ts` }], replays: 'register row 7.6: a body may hold personal data' },
  { id: 'E06', rule: 'No JSON.stringify in contracts, domain code or cloud/src outside the store, adapters and main.ts: a serialised object can carry a personal value past the types.', fix: 'serialise in the cloud store or a seam adapter, the exits, and pass the typed value until then.', checks: [{ enforcer: 'eslint', probe: `${P}packages/cloud/src/http/stringifies.ts` }], replays: 'review M3: Personal escapes through JSON.stringify' },
  { id: 'E07', rule: "Feature pages (features/*/ui) and the shell's pages (packages/command-center/src/*.tsx, src/site/*.tsx and src/stock-station/*.tsx, but each main.tsx) write no className, style, dangerouslySetInnerHTML, classList or createElement, import no .css, and render no lowercase element but strong, em, br and option: they compose @makan/command-center/kit, whose props carry token-level choices. A look the kit lacks is added to the kit.", fix: 'compose @makan/command-center/kit; a look the kit lacks is a token-level prop or a component added to packages/command-center/src/kit.', checks: [{ enforcer: 'eslint', probe: `${P}features/probe-a/ui/writes-classname.tsx` }], replays: "one feature ui stylesheet grew to 1495 lines of classes no other feature could reuse; the rule that held each class in its own feature's sheet caught a misplaced class, not the habit" },
  { id: 'E08', rule: "Kit code (packages/command-center/src/kit) names no raw colour (#hex, rgb, hsl, oklch) or px length inside a utility's arbitrary value: add a token to kit.css and its @theme name. var(--...) and relative units are fine.", fix: 'add the value to packages/command-center/src/kit/kit.css (:root and @theme) and use its utility name.', checks: [{ enforcer: 'eslint', probe: `${P}packages/command-center/src/kit/raw-colour.tsx` }], replays: 'the old styles.css held literal hex values beside its own tokens' },
  { id: 'E09', rule: "Pages (features/*/ui, the shell's pages, tools/showroom/page) spell no locale tag (en-MY), time zone (Asia/Kuala_Lumpur, UTC) or UTC offset (+08:00, T00:00:00Z) and call no toLocale*: money, counts, dates and times come from the kit's marketFormat (@makan/command-center/kit), in the market's locale, zone and currency.", fix: "write money, counts, dates and times with marketFormat from @makan/command-center/kit, which reads the market's locale, zone and currency.", checks: [{ enforcer: 'eslint', probe: `${P}features/probe-a/ui/spells-locale.tsx` }], replays: "about 25 'en-MY' calls, three spellings of Asia/Kuala_Lumpur, two +08:00 and RM in labels, each a page's own copy of Malaysia" },
  { id: 'E10', rule: "Station code (packages/station/src, features/*/station, seams/*/device, packages/hardware-android/src) never imports TextInput: on the station Android build MakanKeyWedge blocks the input focus for every view (a scanner key must never land on a button), so a text field could never be typed into; number entry (phone, buzzer, clip) is an on-screen keypad. The one exception is the laptop browser's key-wedge fallback, packages/station/src/kit/scan-keys.tsx.", fix: 'build number entry as an on-screen keypad of kit buttons (packages/station/src/kit).', checks: [{ enforcer: 'eslint', probe: `${P}packages/station/src/kit/uses-text-input.tsx` }], replays: 'outlet run 15 Nov 2026: Start over took the focus after a scan; the fix blocks focus for every view, which a later TextInput would silently break' },
  { id: 'E11', rule: "Station code takes Text from the kit (@makan/station/kit), never from react-native or react-native-web: the kit's Text (packages/station/src/kit/text.tsx, the one file that wraps the native one) is drawn at the size the kit sets, whatever the device's font size setting says.", fix: 'import Text from @makan/station/kit (packages/station/src/kit/text.tsx).', checks: [{ enforcer: 'eslint', probe: `${P}packages/station/src/kit/uses-native-text.tsx` }], replays: 'outlet kiosk 17 Nov 2026: a device left at 110% font size wrapped Start over onto two lines and soup names onto four' },
  { id: 'E12', rule: "Station code types a seam by its port, `StationAdapters['<seam>']` (packages/station/src/runtime/adapters.ts, from the generated ports.gen.ts), never by its emulator (`Emulators['<seam>']`): a field only the emulator has (a test control, `scan`) would compile against a device adapter that lacks it. The laptop demo (packages/station/src/demo-*.ts, kit/demo.tsx), testing.tsx and tests drive emulators and may.", fix: "type the seam as StationAdapters['<seam>'] from packages/station/src/runtime/adapters.ts.", checks: [{ enforcer: 'eslint', probe: `${P}packages/station/src/runtime/types-by-emulator.ts` }], replays: 'garden audit STN-06, 23 Nov 2026: 17 Emulators[...] types in the station runtime, and Station.devices handing every test control to the app' },
  { id: 'E13', rule: "Pages (features/*/ui, the shell's pages) read a projection through the kit's reader, typed by the feature's manifest (`reader<typeof feature>('<f>').show(groupId, '<projection>')`, the manifest by `import type`), so its rows are the projection's row: they cast no `.rows` and no `rowsOf(...)`, and declare no `rowsOf` or `SignedOut` of their own (the kit's `rowsOf` and `SignedOut`, @makan/command-center/kit). A renamed projection or a changed row field then fails tsc, not the page in the browser.", fix: "read with reader<typeof feature>('<f>').show(groupId, '<projection>') from @makan/command-center/kit (the manifest by `import type`), and take rowsOf and SignedOut from the kit.", checks: [{ enforcer: 'eslint', probe: `${P}features/probe-a/ui/casts-rows.tsx` }], replays: 'audit FEAT-03 (2026-11-23): 62 row casts, 7 local rowsOf and 8 SignedOut copies in features/*/ui, taught by the template (`answer.rows[0] as { total?: number }`), up from 44 casts on 2026-10-22; commit 9246497e renamed 5 KDS projections that the pages named as bare strings' },
  { id: 'E14', rule: 'The environments (MAKAN_ENV: local, test, staging, production) are listed once, ENVIRONMENTS and Environment in @makan/contracts/client: no other code spells the four as an array or a union.', fix: 'import ENVIRONMENTS, or the type Environment, from @makan/contracts/client.', checks: [{ enforcer: 'eslint', probe: `${P}packages/cloud/src/http/lists-environments.ts` }], replays: 'audit CLD-08 (2026-11-23): four copies (the cloud, a feature values module, the kit, the staging adapter), each with its own idea of what staging allows, while live ran as staging' },
  // types: tsc
  { id: 'T01', rule: 'Personal<T> is opaque: not assignable to T; unwrap with reveal() at an exit. tsc does not see it pass through JSON.stringify or a field typed unknown, object or Record; ESLint (restrict-template-expressions, restrict-plus-operands, no-base-to-string) catches templates, + and String().', fix: 'keep the value as Personal<T> and unwrap it with reveal() only at an exit: a seam adapter, an emulator or the cloud store.', checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/personal.type-test.ts' }], replays: 'known-gap.ts compiled on purpose' },
  { id: 'T02', rule: 'Every string in an event payload or a command body is a brand or a literal union (in a command also personal()), and no record is keyed by free text.', fix: "type the field with a brand or a literal union from @makan/contracts (personal() for a person's value in a command), and key records by an id.", checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/personal.type-test.ts' }], replays: 'free text in events was a convention' },
  { id: 'T03', rule: 'A command a customer may issue declares its publicLimit in the manifest; no other command does. A command typed with wide actorKinds skips the type check; declareFeature still throws at load.', fix: 'declare publicLimit on a command only when a customer may issue it, and type its actorKinds narrowly.', checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/kit.type-test.ts' }], replays: "rate-limit.ts named a feature's routes" },
  { id: 'T04', rule: "A manifest matches its folder's command and event tuples; a decider emits and refuses only what its manifest declares; record writes match their record.", fix: "declare the command, event or record in the feature's manifest (commands.ts, events.ts, records), then run `pnpm features gen`.", checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/claims.type-test.ts' }], replays: 'design claims (a)-(d), (g)' },
  { id: 'T05', rule: 'No personal() field in an event payload or a projection row: tsc on the declarations, `pnpm features check` on the registry at run time (a schema built past the types).', fix: "move the personal field to a record and carry its id; join the record by id in the query layer (the manifest's `identity`).", checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/claims.type-test.ts' }, { enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'ADR 0005 Q5.2; audit rule 5' },
  { id: 'T06', rule: 'A group-scoped event kind carries no outlet id and no business day in its envelope.', fix: 'drop the outlet id and business day from the envelope, or declare the event kind outlet-scoped.', checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/claims.type-test.ts' }], replays: 'ADR 0012' },
  { id: 'T07', rule: "A check is typed by its feature's manifest (defineChecks(feature, ...)): it runs only declared command kinds with their schema's input, shows declared projections, drills declared processes, and asserts only refusals the answering command declares.", fix: 'build the check with defineChecks(feature, ...) from @makan/cli/kit and use only the names and inputs its manifest declares.', checks: [{ enforcer: 'tsc', probe: 'packages/cli/tests/kit.type-test.ts' }], replays: "audit rule 4 matched t.run('<feature>', ...) as text; a check copied the default settings" },
  { id: 'T08', rule: "A feature's ui binds a page to every route of its values entry and to no other (bindPages in ui/index.ts; the ordering site's `entry: 'site'` routes, which must be public, bindSitePages in ui/site.ts), and a page's params are its route's; a staff route's path names no group and does not start with /g/ (a staff page is handed the group from the session); and a section only to a slot the kit declares (kit/slots.tsx), reading with that slot's props and answering its lines, a needs-attention line linking by the name and params of a staff route of its own feature, never a spelled path.", fix: 'bind one page per route of the values entry with bindPages in ui/index.ts (bindSitePages in ui/site.ts), and link by route name and params.', checks: [{ enforcer: 'tsc', probe: 'packages/command-center/src/kit/tests/routes.type-test.ts' }], replays: "app.tsx matched a feature's paths with its own regexes; a route without a page" },
  { id: 'T09', rule: "A `station` command emits only station-raised event kinds and a `cloud` command none (StationEmitsCheck); the station executor refuses at run time what a cast slips past.", fix: 'emit from a station command only station-raised event kinds, and none from a cloud command; move the rest to a process.', checks: [{ enforcer: 'tsc', probe: 'packages/contracts/src/tests/station.type-test.ts' }], replays: 'RATIONALE 3.1: one domain, two runtimes' },
  { id: 'T10', rule: "A feature's station surface binds a screen component to every screen of its values entry and to no other (bindScreens).", fix: 'bind one screen component per screen of the values entry with bindScreens in station/index.ts.', checks: [{ enforcer: 'tsc', probe: 'packages/station/src/kit/tests/screens.type-test.ts' }], replays: 'RATIONALE 3.2: the T08 rule for stations' },
  { id: 'T11', rule: "A recipe step's `printed` is typed by the printer port, read through the composed emulator's type (no hand mirror), so a field, size, line kind or document kind the port does not print fails tsc; and a recipe whose `printed` would pass with nothing proven never loads (recipe() throws, runRecipe refuses one built past it): `printed` on a line other than `seam printer inbox --key`, a `seam printer inbox` line naming more than one key, counted in the words the runner hands the CLI (recipeWords: a `--key` or `--key=` word, quoted or not; the runner refuses a captured value with a space, a double quote or a leading `--`, or an empty one, so filling a hole never changes the words), `expect` beside `printed`, an empty expectation, or `'nothing'` on a key that is not a captured event id (an earlier step's `capture` of an `eventId`).", fix: "put `printed` only on a `seam printer inbox --key <one key>` line, alone and not empty, and `'nothing'` only under a captured event id.", checks: [{ enforcer: 'tsc', probe: 'packages/cli/tests/kit.type-test.ts' }, { enforcer: 'vitest', probe: 'packages/cli/tests/verify.test.ts' }], replays: "review of #431: `printed: 'nothing'` on a key nothing asked under, or beside a second `--key`, and `printed: {}` counted as a journey's proof (F09), and PrintedLine was a hand copy of the port's lines" },
  // feature folders: `pnpm features check`
  { id: 'F01', rule: 'Under features/ and seams/ sit unit folders (a name, or features/_template and seams/_template) holding the surface folders layout.json names (and FEATURE.md, MAP.gen.md in a feature); nothing else, so no file escapes every shell.', fix: 'move the file into <root>/<unit>/<surface>/ (tools/features/layout.json), or delete it.', checks: [{ enforcer: 'features-check', probe: `${P}features/probe-a/stray/helper.ts` }], replays: 'a stray file in a feature folder compiled nowhere and tsc stayed green (judge)' },
  { id: 'F02', rule: "Every generated file equals what its generator writes: the shells' compositions, *.gen.ts, each feature's MAP.gen.md, packages/cli/help.snapshot.json and tools/features/journeys.gen.json from `pnpm features gen`, and AGENTS.md's rule table from `pnpm agents-md`; tools/features/journeys.fnb-pos.txt, the fnb-pos Journeys table they are read from, matches the sha256 of its stamp, so a hand edit is a tool error.", fix: 'run `pnpm features gen` (and `pnpm agents-md` for AGENTS.md) and commit what it writes; never edit a generated file.', checks: [{ enforcer: 'features-check', probe: `${P}packages/domain/src/features.gen.ts` }, { enforcer: 'vitest', probe: 'tools/boundaries/src/agents-md.test.ts' }], replays: 'hand-synced lists: the registry line per feature; rules lived in prose nothing checked' },
  { id: 'F03', rule: 'Every features and seams code file is compiled by exactly the shell project layout.json names for its surface (tsconfig cannot read layout.json).', fix: "include the surface's folder in the project tools/features/layout.json names for it, and in no other tsconfig.", checks: [{ enforcer: 'features-check', probe: `${P}features/probe-a/e2e/journey.spec.ts` }], replays: 'a file outside every include is silently uncompiled; TS6307' },
  { id: 'F04', rule: "No feature's name as a path segment of a string literal, and none of its command, event, record, projection or process names as a whole literal, outside its folder (tests included; generated files and module specifiers aside): declare it in the feature and read it from the registry or its values entry. Blind spots, so judgment still applies: a name built by concatenation or split across template parts, files that are not TS or JS (JSON, YAML, CSS, Markdown), comments, a feature's fact that is not one of its names (a path without its name segment, a value), and a feature named after an actor kind (`staff`), whose name is found only as a `/`-delimited path segment, never bare or in prose. Noise: a feature or declared name that is a common word (`members`, `join`) flags every such literal elsewhere, so name them distinctly.", fix: "declare the name in the feature and read it from the registry (@makan/domain) or the feature's values entry.", checks: [{ enforcer: 'features-check', probe: `${P}packages/cloud/src/http/rate-limit.ts` }], replays: "rate-limit.ts guarded a feature's start-sign-up route, queries.ts joined its member record, app.tsx matched its members path; shell tests drove it by name" },
  { id: 'F05', rule: "Every package a features or seams file imports is declared by its shell's package.json (dependencies; devDependencies too for tests) and by features/package.json or seams/package.json: no shell's graph hides what it compiles.", fix: "add the package to the shell's package.json (dependencies, or devDependencies for a test) and to features/package.json or seams/package.json.", checks: [{ enforcer: 'features-check', probe: `${P}features/probe-a/checks/imports-minimatch.ts` }], replays: 'the domain shell imported zod and libphonenumber-js through a feature; a pnpm --filter graph that lies' },
  { id: 'F07', rule: "Command, event, projection and record names use CONTEXT.md's words, never its avoided terms (tools/features/avoided-terms.json).", fix: 'rename it with the CONTEXT.md term that tools/features/avoided-terms.json names for the avoided word.', checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'audit rule 6' },
  { id: 'F08', rule: 'Every scenario a seam declares is armable on its emulator, so every drill can run.', fix: "make the emulator's arm() accept every scenario the seam's port declares.", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'audit rule 3' },
  { id: 'F09', rule: "A recipe that proves a journey names one tools/features/journeys.gen.json lists (the Journeys table of fnb-pos docs/spec/mvp.md, vendored at a stamped commit by `pnpm features journeys:sync`; approved or proposed), of its own feature, and asserts the journey's promise: a step expects event kinds (`events`), a shown row's fields (`row`), fields no shown row holds (`noRow`), a document the printer inbox shows (`printed` on a `seam printer inbox` line; T11) or a refusal; `printed: 'nothing'` under a captured event id still runs, but counts only in a recipe that also holds such a printed document, since alone, keyed on an event that never prints, it proves nothing; `pnpm features check` reports every approved journey no passing recipe proves, and lists the proposed ones apart.", fix: "name a journey of the recipe's own feature from tools/features/journeys.gen.json, and assert its promise on a step (events, row, noRow, printed or expect: { refused }).", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: "what the spec asks for and what the recipes drive were two lists no tool compared; 'proven' meant commands accepted, so a withdraw that cleared both channels still proved consent per channel (phase 2 review M3)" },
  { id: 'F10', rule: "`pos <f> verify` proves a feature on a fresh emulator: its checks pass and exercise every command, projection and process (verify observes what each check ran, showed and drilled, and fails a full run that leaves one out), every recipe (its `pos` lines) runs as written through the CLI's argv parser, and its crowds (`pos <f> crowd`) pass with a few people; `pnpm features check` runs it for every feature, at least one check and one recipe each, then twice more on the state the first run left (`--no-recipes`: a recipe runs on a fresh emulator of its own), so a check or crowd that takes a fixed id or name, and passes only on a fresh emulator, fails. A feature that declares itself a library (`library: true`, never inferred from an empty manifest) has unit tests of its own under domain/tests instead, and declares no command, projection or process. A process no check can reach by design (no seam to drill, reacting to no event a command of its own emits, and reading live trading only while the emulator trades as test) counts when the feature's checks name it in `provenElsewhere` with the test that proves it; verify refuses an entry for a process it could reach, and `pnpm features check` holds the test file to one under the feature's own folder that names the process.", fix: 'run `pnpm pos <f> verify` and make every check and recipe pass on a fresh emulator and on a kept one, exercising every command, projection and process, with ids taken from the run.', checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }, { enforcer: 'vitest', probe: 'packages/cli/tests/verify.test.ts' }], replays: 'the verify:emulator step named one feature and ran no other; run instructions never run; coverage was a `covers` list a check claimed, counted by the audit; two checks bound a fixed pass and a fixed station\'s outlet, and a verify failed every run after the first on a kept emulator (#410)' },
  { id: 'F11', rule: 'Passing recipes prove at least `provenFloor` approved journeys (tools/features/journeys.floor.json): raise it when a journey becomes proven, lower it only when the product drops one.', fix: 'prove the journey again with a passing recipe; lower provenFloor in tools/features/journeys.floor.json only when the product drops the journey.', checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'the not-proven list was a report, so the proven count could fall from 3 to 0 and stay green (phase 2 review L7)' },
  { id: 'F17', rule: "An approved journey a passing recipe proves and a person sees on a screen (its Surface in the Journeys table is not none) has a test tagged `journey('<id>')` on its surface: unattended station or KDS display, a station test (`*.station.spec.ts`); command center, customer page or member page, a browser test (projects phone-360, desktop, journeys); a tag on the other surface does not count. Report only for now: `pnpm features check` lists each one without, and fails on none. Passing is the browser jobs' answer: the tags are read from the spec files, and every tagged test runs in a browser job of the same required `check`, in full on main. Blind spots: a test skipped at run time (`test.skip(condition)` in its body), and whether the test acts as the person would, which review checks.", fix: "tag a test of the journey's own surface `journey('<id>')` that acts as the person who sees it: a station test (`*.station.spec.ts`) for the unattended station or the KDS display, a browser test (phone-360, desktop or journeys) for the command center, the customer page or the member page.", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'an approved journey seen on a screen was proven by its recipe alone: on main 61 such journeys had no test of the screen, the kiosk and the KDS none at all (plan #59, D-002)' },
  { id: 'F15', rule: "No recipe is pending (`pending: '<journey>'`, a shape PR's recipe, R-020 and R-022): `pnpm features check` reports each, and fails on one unless `--allow-pending`, which only the gate's push tier passes (the pre-push hook's static tier skips recipes), so a shape PR pushes and CI never merges one; in CI the unit and browser jobs run `pnpm features pending` first, the same list, and are red at once beside it.", fix: "build the logic until the recipe passes, then change its `pending: '<journey>'` to `journey: '<journey>'`.", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'a shape PR is red at its recipe by design, so the pre-push hook refused it and only --no-verify pushed it' },
  { id: 'F18', rule: "A feature of pillar WMS imports no feature of pillar POS, KDS or CRM, and none of those imports a WMS feature, in any surface, tests included: WMS is sold alone as well as in the suite, so each edition builds without the other. Each reads the other through a seam port with an adapter per edition (WMS's sales in: folded from POS events in the suite, imported from FeedMe or StoreHub alone), or through @makan/contracts and the kernel features (pillar none). Blind spots, so judgment still applies: a path built at run time, a kernel feature that imports a pillar feature and is imported by the other (WMS reaching POS through a kernel feature), and a feature whose manifest names the wrong pillar. A feature that needs several pillars (a manifest naming two or more, such as WMS and POS for the suite's sales folded into stock) runs only where every one is on: it may import features of each of its pillars and kernel ones, and no feature lacking one of them (a single-pillar or kernel feature) imports it; WMS and POS still never import each other directly.", fix: "move what both need into @makan/contracts or a kernel feature (pillar none), read the other pillar through a seam port with an adapter for each edition, or put a bridge that needs both in a feature naming both pillars.", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: "WMS's set-up took ItemCode from the menu's domain, so WMS alone could not build without POS (shared data contract, Joel 2026-12-11)" },
  { id: 'F19', rule: "Every command, event, projection, record and refusal a feature declares has a row in docs/glossary, under `## Feature `<feature>`` and its kind's heading in its system's file, with what it means: a name lands only with its row, where the naming owner reviews it against docs/glossary/README.md's rules. Blind spot: a change to docs/glossary alone runs no `features check` until the next change that does (always on main).", fix: "add the name's row under its feature and kind in its system's file in docs/glossary, with a one-line meaning, for the naming owner to review.", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: "the same reason was refused in different words across features ('not at a kiosk' and 'not at an unattended station', 'wrong outlet' and 'another outlet'), and a receipt number was a string in POS and a counter in KDS, because no list of names existed to check a new one against (naming owner, 2026-12-12)" },
  { id: 'F13', rule: "Every field and choice of a file a recipe reads (`--from`) has the owner's words in its feature's checks/words.ts (`fields`, `values`; a null field is an id the owner never sets): the showroom's settings form never shows a raw field name.", fix: "add the owner's words for the field or choice to the feature's checks/words.ts (defineWords: fields, values).", checks: [{ enforcer: 'features-check', probe: 'tools/features/src/showroom.test.ts' }], replays: "the showroom's settings read 'Channels whatsapp' and 'Distribution rewards per inviter' (M2 review)" },
  { id: 'F14', rule: 'The parity ledger (tools/features/parity.json: one row per capability of the Restosuite and FeedMe parity matrix, and rows of our own) claims no more than the code proves: a row marked built names at least one proof, every proof is a journey tools/features/journeys.gen.json lists, and every proof is proven by a passing recipe.', fix: 'mark a row built only with a proof, a journey of tools/features/journeys.gen.json that a passing recipe proves.', checks: [{ enforcer: 'features-check', probe: 'tools/features/src/check.test.ts' }], replays: 'the matrix\'s makan-os column went stale against main within a day (v3 to v4, 2026-10-15)' },
  // repository: vitest
  { id: 'V01', rule: 'No code under docs/ and no docs/design/*/sketch/: the code is the design.', fix: 'delete the code under docs/ and point the prose at the code that holds the design.', checks: [{ enforcer: 'vitest', probe: 'tools/boundaries/src/repo.test.ts' }], replays: 'the sketch said the emulator counts up from 100000' },
  { id: 'V02', rule: 'Every *.test.ts and *.test.tsx is run by exactly one vitest project, and every *.spec.ts (the probe fixtures aside) by a Playwright project of packages/command-center/playwright.config.ts.', fix: 'name the file *.test.ts(x) in a folder one vitest project includes (vitest.config.ts), or *.spec.ts in an e2e folder a Playwright project matches (packages/command-center/playwright.config.ts).', checks: [{ enforcer: 'vitest', probe: 'tools/boundaries/src/repo.test.ts' }], replays: 'the store contract test sat outside the vitest include; a *.test.tsx and a *.spec.ts outside an e2e folder ran nowhere, all green (phase 2 review M1)' },
  { id: 'V03', rule: 'Every source file is in exactly one ESLint zone, and no two blocks configure the same rule for the same file.', fix: 'put the file in exactly one zone of ZONES in tools/boundaries/rules.ts, and set each ESLint rule once per zone.', checks: [{ enforcer: 'vitest', probe: 'tools/boundaries/src/zones.test.ts' }], replays: 'ce00842: block order held only by a comment' },
  { id: 'V04', rule: 'Every engine-checked rule fires on its probe and nothing fires on a `// probe: none` file.', fix: 'make the rule fire on the probe its row names, and keep every `// probe: none` file clean.', checks: [{ enforcer: 'vitest', probe: 'tools/boundaries/src/probes.test.ts' }], replays: 'checks configured that enforced nothing' },
  { id: 'V05', rule: "CI's gate jobs and the pre-push hook install and run `pnpm run ci` (tools/gate/src/steps.ts) and nothing else, and CI's required `check` passes only when every gate job did (CI's deploy jobs run only after it: deploy-staging on a push to main, deploy-live only on a push to the live branch): the hook only its static tier (the leak checks and `features check --static`), for every push, once per pushed ref's tip in a temporary worktree of that commit, never on the folder it is pushed from; CI every step, split by `--job` across its matrix, which runs every job of steps.ts once, on every push to main and every pull request but a draft; both scoped by the files changed against the base and in full on main; `pnpm install` sets core.hooksPath to .githooks in the worktree's own config, so it also holds in a no-mistakes run's worktree, which starts pinned to the gate's hooks folder.", fix: 'change what the gate runs only in tools/gate/src/steps.ts; the pre-push hook and ci.yml run `pnpm run ci` and nothing else.', checks: [{ enforcer: 'vitest', probe: 'tools/gate/src/gate.test.ts' }], replays: "CI never ran; ci.yml and `pnpm ci` listed different steps; a push from worktree A gated the files of A, not the pushed branch; a no-mistakes run pushed a stale MAP.gen.md to CI because its worktree's hooks folder had no pre-push" },
  { id: 'V06', rule: '`pnpm test:pg` runs the store contract, which wipes its database, on TEST_PG_URL when a developer sets it, else a throwaway Postgres (CI included); never on DATABASE_URL.', fix: 'set TEST_PG_URL to a database you may wipe, or leave it unset for a throwaway Postgres; never point it at DATABASE_URL.', checks: [{ enforcer: 'vitest', probe: 'tools/gate/src/gate.test.ts' }], replays: 'unit 3 skipped test:pg: it needed a DATABASE_URL; review H1, H3' },
  { id: 'V11', rule: "A live station never deletes an event: in a station event store adapter (the TypeScript of seams/station-event-store/emulator and device, the Kotlin, Java and SQL of packages/hardware-android and the SQL of seams/station-event-store), only `forget`, which drops test events of a closed epoch, removes one. Flagged, one case each in tools/boundaries/src/removals.test.ts: DELETE FROM, TRUNCATE, DROP TABLE, REPLACE INTO, UPDATE, ALTER TABLE ... RENAME or DROP, RENAME TO events, INSERT ... ON CONFLICT ... DO UPDATE and a cascading foreign key of the events table or of a table that arrives through a substitution or a + (a projection table spelled by name may be cleared and rebuilt); VACUUM INTO, ATTACH, PRAGMA writable_schema, journal_mode OFF or MEMORY and synchronous OFF anywhere; in TypeScript splice, pop, shift, delete, clear, fill, copyWithin and Reflect.deleteProperty (by name, as x['splice'] or through .call and .apply), the `delete` operator, any write to `length`, a slot overwritten by index, and calls that remove or overwrite a file (unlink, rm, truncate, writeFile, rename, copyFile, createWriteStream, an open for writing, expo's deleteAsync, moveAsync, writeAsStringAsync, deleteDatabaseAsync); in Kotlin and Java SQLiteDatabase delete, update and replace of events, CONFLICT_REPLACE and deleteDatabase, and in an `eventstore` package also file removals and overwrites and collection removals and overwrites (no `forget` exemption there); the emulator's test control `reset` aside, which a device adapter does not have. Blind spots, held at run time by the invariant every adapter runs (seams/station-event-store/port/tests/never-deletes.ts: random runs of every operation, nothing lost, changed or held twice, no sequence reused) and T1.1 to T1.5: a statement or a method name assembled across variables or calls or computed (`log[name]()`, SQL read from a resource file), a collection rebuilt or reassigned without some events (filter then assign, Map.set of a shorter stream), a method taken off its object (`const { splice } = held`), Object.defineProperty on length, Kotlin or Java reflection and JNI, and a held event changed through a reference. Outside code: a disk that loses a write it said was on it (the device adapter runs WAL with synchronous FULL, so a power cut loses no committed event, and its own triggers refuse an UPDATE of an event and a DELETE outside forget), Android's Clear storage, uninstall or a factory reset, and a failed disk; the cloud copy and the nightly reconcile catch those.", fix: 'append events and never remove one: drop test events of a closed epoch only through forget, and rebuild a projection from the log.', checks: [{ enforcer: 'vitest', probe: `${P}seams/station-event-store/device/index.ts` }], replays: 'Joel 2026-11-06: make sure this delete process does not happen (nightly reconcile spec R1, T1.6); Joel 2026-11-07: test every possible way of a potential deletion path' },
  { id: 'V12', rule: "A pull request into main merges only on a clean no-mistakes run (a pull request into an integration branch raises no no-mistakes run and gets no attestation check: it moves on CI's `check` alone, and main's gate holds when the integration branch comes to main): the required `attestation` check (.github/workflows/attestation.yml, tools/gate/src/attestation.ts) reads the attestation no-mistakes writes into the PR body and fails on a missing one, an override, a skipped intent, review, push or ci step (rebase skips when the branch already holds main; test, document and lint may be skipped only when the run starts, a review-only run, since CI's required `check` runs the gate), a step skipped at a gate after it ran, a warning or an error left open, a high-risk review, a step with no readable summary line, or a head that is not the attested commit plus merges of main, each git's own merge or one that differs from it only in derived files (tools/gate/src/derived.ts, plain files changed in place) that main's generator (the merged main commit must hold main's own), run in a docker sandbox (no network, no token, no root) over the merge with every derived file deleted first, writes byte for byte (a conflict in MAP.gen.md resolved by `pnpm features gen`; a fork PR's merges must be git's own). GitHub runs main's copy of the workflow (pull_request_target) and it checks out main's copy of the judge, so a PR can loosen neither, and it posts the check as the makan-os-attest GitHub App, with a key only main's workflow can read (the `attestation` environment), which the ruleset pins the check to, so no workflow's GITHUB_TOKEN can fake it; only Joel merges past it (the ruleset's bypass). Agents fix findings or stop and report; they never approve their own or skip a step at a gate.", fix: 'into main: fix each finding in a new commit and run `no-mistakes axi run --skip test,document,lint --intent "..."` again; never override a step, skip one at a gate or approve your own finding.', checks: [{ enforcer: 'vitest', probe: 'tools/gate/src/attestation.test.ts' }], replays: 'GRD-04: #231, #242, #256, #257, #259 and #261 merged over an overridden failed test step, #214 over an open review error, #269 with no attestation; review-only (2026-12): test, document and lint repeated the gate at 67 of 118 agent-hours' },
  { id: 'V13', rule: "No comment in TypeScript or JavaScript (generated files aside) but these: a license header; a `/** */` doc on an exported declaration or on a member of one (not a private member, nothing inside a function body or an initializer); a tool directive (`@ts-expect-error` and `eslint-disable*` with their reason after it, `eslint-enable`, `prettier-ignore`, a coverage ignore, a triple-slash reference, `@vitest-environment`); the `// probe:` line 1 of a tools/boundaries/probes file, which src/probes.ts reads; a comment holding a URL, the issue or vendor document of a constraint we cannot reshape. Say anything else in a name, a type or a test. Until the comments older than the rule are gone, the static tier (`pnpm comments check --base <ref>`, the gate's base) fails only on one the branch adds against its merge base (one whose words no file the branch touches held there, so a moved or re-indented comment passes and an edited one fails); it is no V14 suppression because its baseline is that merge base and it stores no counts, so the folder-by-folder cleanup PRs share no count file; `pnpm comments report` counts what is left per folder, `pnpm comments list <path>` fails while a folder holds one, and `pnpm comments prove --base origin/main` fails unless a branch changed nothing but comments (its syntax tree and its directives the same). Blind spots, so judgment still applies: Kotlin, Java, SQL, CSS, shell and YAML comments; comment text a generator writes into a generated file; whether a URL names a constraint we cannot reshape and whether a doc states a contract or narrates; words moved from a comment into a string.", fix: 'delete the comment and say it in a name, a type or a test; keep only a license header, a `/** */` doc on an exported declaration, a tool directive with its reason, a probe line 1 or a URL to a constraint we cannot reshape; run `pnpm comments check --base origin/main` before pushing.', checks: [{ enforcer: 'vitest', probe: 'tools/gate/src/comments.test.ts' }], replays: 'agents narrated code and excused workarounds in about 19,500 comment lines across 1,200 files (task 333, 2026-12-07)' },
  { id: 'V14', rule: "A suppression only falls: eslint-suppressions.json (ESLint's bulk suppressions, `{ file: { rule: { count } } }`) holds a new row's old breaches by count, and every lint applies it, so one breach over a count fails; a count above its file's breaches fails until `pnpm lint --prune` lowers it, an entry for a file that is gone, or on a full lint one ESLint does not lint, fails, and the static tier (`pnpm run suppressions --base <ref>`) fails a count raised or a key added against the merge base, unless git sees the file renamed (-M) or the same PR edits this file to add the rows whose zones configure that entry's ESLint rule, every such row new (its id named nowhere in the base's copy of this file), and that rule is new to the base: a rule of the repo's own plugin (boundaries/<name>, eslint.boundaries.js) that the base's suppressions do not hold and its rules.ts and ESLint config do not name, and a base with no rules.ts excuses nothing; `pnpm lint --suppress <eslint rule>` writes the entries, never for a row id; after a merge conflict in it, take either side whole and run `pnpm lint --prune`.", fix: "fix the breach instead of raising a count; after fixing breaches run `pnpm lint --prune` to lower the counts and drop gone files; write entries only for the old breaches of a new row's new rule, with `pnpm lint --suppress <eslint rule>` in the PR that adds the row; after a merge conflict in eslint-suppressions.json take either side whole and run `pnpm lint --prune`.", checks: [{ enforcer: 'vitest', probe: 'tools/gate/src/suppressions.test.ts' }], replays: "lauren's bans (task 427): a row that waits for every breach to be fixed never lands, and a count kept in rules.ts (LEGACY_PAGES) made every cleanup high-risk" },
  { id: 'V15', rule: 'A proof log is the output of `pnpm proof red|green <test files>` (tools/gate/src/proof.ts): its first line is the full sha it ran at, its second the files and any uncommitted path, and it holds only when a red fails on an assertion of a test that loaded and a green passes every named test with none skipped; anything else ends REFUSED, each reason with its fix, and exits 1.', fix: 'run `pnpm proof red <test files> > red.log` at the base with only the test added and `pnpm proof green <test files> > green.log` at the PR head, and hand over both logs.', checks: [{ enforcer: 'vitest', probe: 'tools/gate/src/proof.test.ts' }], replays: 'audit 2026-12-06 and 07, findings 10, 15 and 24: board evidence/244/test-red.log was red on "Failed to resolve import ../group-face.tsx" with no test run; red logs on a missing method or element, logs with no sha, and #443 pass.log at another commit than the one merged' },
  // what a person runs: Playwright, in `pnpm e2e`
  { id: 'P01', rule: "`pnpm dev` prints only lines that work: started as a person starts it, its banner's sign-in address, email and password sign in, every public page it lists (read from the features' routes, never spelled in the shell) opens, and a code an emulator's line prints (its `banner`, from the emulator's own constant) is the code it sends: each `*.dev.spec.ts` journey uses only the banner.", fix: "print only lines `pnpm dev` serves: read paths from the features' routes and codes from the emulator's own constant, and cover each in a *.dev.spec.ts journey.", checks: [{ enforcer: 'playwright', probe: 'packages/command-center/e2e/dev-banner.dev.spec.ts' }], replays: "the banner spelled a feature's join path by hand, and J01 trusted lines nobody ran; the printed code was a hand copy of the emulator's and no journey typed it (phase 2 review L3)" },
  // judgment: no engine can check these
  { id: 'J04', rule: "Event driven unless it cannot be, so no system drifts out of sync: every change of state is an event a decider emits from a command; every read model, screen, file and report is a projection folded from events, never a row written beside them; a timer or deadline records its own event when it fires (deciders read the command's issuedAt, never a clock); an outside system (card terminal, mall sales feed, AutoCount, email and WhatsApp providers) sits behind a seam adapter whose process records each reply as an event and, when no reply comes, retries or records the missing reply as an event; a decision that moves money or stock reads the event stream or a projection made consistent for that decision, never a screen's copy. Where something cannot be an event (a password hash, a session, a cache a projection rebuilds), the PR says why.", fix: "emit an event from the feature's decider and fold it into a projection the screen reads; put the outside system behind a seam port with a process that records its answer, and its silence, as events; schedule a timer as a command whose decider records that it fired.", checks: [{ enforcer: 'judgment', why: 'parts are held by engines (E01, R05 and R25 keep clocks and the cloud out of decisions, V11 keeps events, T02 types them), but whether a new table, timer, outside call or screen goes around the stream no engine can tell' }], replays: 'Joel 2026-12-13: make everything event driven unless it cannot be, the core design principle, so that no system gets out of sync' },
  { id: 'J01', rule: 'Paste run or login instructions only from output you produced this turn.', fix: 'run the command in this turn and paste its real output.', checks: [{ enforcer: 'judgment', why: 'what an agent pastes into a chat reaches no file, commit or PR the gate reads; P01 holds what it may paste from, the banner pnpm dev prints' }], replays: 'a quoted dev banner that did not exist, a stale code, a wrong phone format' },
  { id: 'J02', rule: "A choice that is the business's to make (a price, a reward or its tier, a cap, a schedule, a threshold, which options a customer sees) is set by that business in the command center, from the options its feature declares: code holds the default and the allowed range, never the business's choice as a constant. A feature that adds such a choice adds its command center setting in the same lane.", fix: "declare the choice in the feature (a command and a projection the command center reads, with its options and default), and set it in the command center; keep only the default and the allowed range in code.", checks: [{ enforcer: 'judgment', why: "no engine can tell a business's decision from an engineering constant" }], replays: "Joel 2026-12-12: the command center configures anything that needs a business's input or decision, with configurable options (the kiap game's reward tiers: cashback, vouchers, merch later)" },
  { id: 'J03', rule: "A weighed item's price, wherever a customer sees it (kiosk, order page, receipt, game, member screens), is stated per 50 g, written like RM3.50/50g: the amount is the business's setting (J02), the 50 g unit is not, so no setting, default or fallback states it per another unit. A price that is not whole sen per 50 g is refused where it is set, never shown per 100 g instead. Prices stay held and computed per 100 g in the domain; only what a customer reads is per 50 g.", fix: "state the tariff with the 50 g unit (the bill's values module has `tariffPer(50, senPer100g)`, which is null for an odd rate), and refuse a base price that is not whole sen per 50 g when it is set.", checks: [{ enforcer: 'judgment', why: 'which screens a customer reads is not something an engine can list' }], replays: "Joel 2026-12-12: hard rule, RM3.50/50g everywhere a customer sees; the kiosk stated per 100 g by default and fell back to it for an odd rate" },
] as const satisfies readonly RuleRow[];

export type RuleId = (typeof rules)[number]['id'];
/** The ids one engine catches: every row with a check of that enforcer, folded rows included. */
type IdWith<R, E extends Enforcer> = R extends { readonly id: infer I; readonly checks: readonly { readonly enforcer: infer A }[] } ? (E extends A ? I : never) : never;
type IdOf<E extends Enforcer> = IdWith<(typeof rules)[number], E>;

/**
 * The rows AGENTS.md carries in full, in the order it shows them: the ones an
 * agent breaks before any engine runs (judgment, and the process rules that
 * decide whether work lands) and the ones that shape code as it is written.
 * Every other row is a lookup in this file when a tool goes red.
 */
export const INLINE_RULES = ['J04', 'J01', 'J02', 'J03', 'V13', 'V12', 'F15', 'F09', 'F18', 'F19', 'V11', 'F04', 'T01', 'T02', 'E01', 'R17', 'R20', 'R21', 'R25', 'R27', 'E07', 'E09', 'E10', 'E13'] as const satisfies readonly RuleId[];

// ---------------------------------------------------------------------------
// dependency-cruiser. Paths are repo-relative. A pattern that reuses a capture
// group ($1) is written by hand, never derived from a glob: picomatch emits
// non-capturing groups, $1 stays empty and the rule never matches.

/** An npm package by name, installed (pnpm: node_modules/.pnpm/<name>@<v>/node_modules/<name>/...) or not (the bare name). */
const npm = (names: string): string => `(^|(^|/)node_modules/)(${names})(/|$)`;
const TESTS = '/tests/|\\.test\\.ts$|^packages/contracts/src/testing-vitest\\.ts$';
const SDK_AND_HTTP = npm('undici|node-fetch|axios|got|ky|@aws-sdk/[^/]+|@google-cloud/[^/]+|twilio|@sentry/[^/]+|openai|@anthropic-ai/[^/]+');
const DB_CLOCK_NET = npm('pg|postgres|@electric-sql/pglite|better-sqlite3|expo-sqlite|knex|drizzle-orm|kysely|date-fns|dayjs|luxon|moment|hono|@hono/[^/]+|react|react-dom|react-native|expo[^/]*');
const DOMAIN_ALLOWLIST = npm('zod|@noble/hashes|libphonenumber-js');

/** Domain code: the domain shell, every feature's domain surface, every seam's port. */
const DOMAIN = '^packages/domain/|^features/[^/]+/domain/|^seams/[^/]+/port/';
const UI = '^packages/command-center/src/|^features/[^/]+/ui/';
/** A feature's values modules: its values.ts entry and the *.values.ts modules the entry re-exports. */
const VALUES = '^features/[^/]+/domain/(values|[^/]+[.]values)[.]ts$';
const WORKSPACE = '^(packages|tools|features|seams)/';
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const roots = Object.entries(layout.roots);

/**
 * R01, per root of layout.json (features, seams): inside a root, a unit's
 * surface reaches another unit or surface only through an entry ($1 and $2
 * captured from from.path, written by hand, never derived from a glob);
 * from outside the root, only through an entry too. `*` in an entry is one
 * path segment.
 */
const ENTRY_ONLY = roots.flatMap(([root, { surfaces }]): Edge[] => {
  const entries = Object.entries(surfaces)
    .flatMap(([name, surface]) => surface.entries.map((entry) => `${name}/${escaped(entry).replaceAll('\\*', '[^/]+')}`))
    .join('|');
  const deep = { path: `^${root}/[^/]+/[^/]+/` };
  return [
    { from: { path: `^${root}/([^/]+)/([^/]+)/` }, to: { ...deep, pathNot: [`^${root}/$1/$2/`, `^${root}/[^/]+/(${entries})$`] } },
    { from: { pathNot: `^${root}/` }, to: { ...deep, pathNot: `^${root}/[^/]+/(${entries})$` } },
  ];
});

/** R18: per surface, the surfaces of its root it may not import (any unit's), from layout.json `mayImport`. */
const SURFACE_MATRIX = roots.flatMap(([root, { surfaces }]) =>
  Object.entries(surfaces).flatMap(([name, surface]): Edge[] => {
    const banned = Object.keys(surfaces).filter((other) => other !== name && !surface.mayImport.includes(other));
    return banned.length === 0 ? [] : [{ from: { path: `^${root}/[^/]+/${name}/` }, to: { path: `^${root}/[^/]+/(${banned.join('|')})/` } }];
  }),
);

/** The shells' generated compositions (layout.json `compose`): the only shell files that import feature and seam code (R17). */
const GENERATED = roots.flatMap(([, { surfaces }]) => Object.values(surfaces).flatMap((surface) => (surface.compose ?? []).map((compose) => compose.file)));

/** R19: a composed seam surface (emulator, adapters) is reached by its shell's generated file, from inside itself, or by a test. A surface others may import (the port, also composed for the station: ports.gen.ts) stays open to them. */
const SEAM_SURFACES = layout.roots['seams']?.surfaces ?? {};
const IMPORTED_SEAM_SURFACES = new Set(Object.values(SEAM_SURFACES).flatMap((surface) => surface.mayImport));
const COMPOSED_SEAM_PARTS = Object.entries(SEAM_SURFACES).flatMap(([name, surface]): Edge[] =>
  surface.compose === undefined || IMPORTED_SEAM_SURFACES.has(name) ? [] : [{ from: { pathNot: [...surface.compose.map((compose) => `^${escaped(compose.file)}$`), `^seams/[^/]+/${name}/`, TESTS] }, to: { path: `^seams/[^/]+/${name}/` } }],
);

interface Edge {
  readonly from: Readonly<Record<string, unknown>>;
  readonly to: Readonly<Record<string, unknown>>;
}

const graph: Readonly<Record<IdOf<'depcruise'>, Edge | readonly Edge[]>> = {
  R01: ENTRY_ONLY,
  R02: { from: { path: `^packages/contracts/|${DOMAIN}`, pathNot: TESTS }, to: { dependencyTypes: ['npm', 'npm-dev', 'npm-optional', 'npm-peer', 'npm-no-pkg', 'npm-unknown'], pathNot: DOMAIN_ALLOWLIST } },
  R03: { from: { path: DOMAIN, pathNot: TESTS }, to: { path: WORKSPACE, pathNot: `^packages/contracts/|${DOMAIN}` } },
  R04: { from: { path: '^packages/contracts/' }, to: { path: WORKSPACE, pathNot: '^packages/contracts/' } },
  R05: { from: { path: `^packages/contracts/|${DOMAIN}`, pathNot: TESTS }, to: { dependencyTypes: ['core'] } },
  R06: { from: { pathNot: '^seams/[^/]+/adapters/|^packages/hardware-android/' }, to: { path: SDK_AND_HTTP } },
  R07: { from: { path: '^packages/emulators/|^seams/[^/]+/emulator/' }, to: { path: [SDK_AND_HTTP, DB_CLOCK_NET] } },
  // R08's two ways in: the cloud's inside, by any import; the cloud's root, by a value import.
  R08: [
    { from: { path: UI }, to: { path: '^packages/cloud/src/(store|runtime|processes|adapters|auth)/' } },
    { from: { path: UI }, to: { path: '^packages/cloud/', dependencyTypesNot: ['type-only'] } },
  ],
  R09: { from: { pathNot: '^packages/cloud/(src/(store/|main\\.ts$)|tests/store\\.contract\\.test\\.ts$)' }, to: { path: '^packages/cloud/src/store/(identity-key|bearer-code-key)\\.ts$' } },
  // R12's two ways in: importing reveal outside an exit, and reaching it through another module (src/reexports.ts holds the third, a re-export).
  R12: [
    { from: { pathNot: `^packages/cloud/src/store/|^seams/[^/]+/(adapters|emulator)/|${TESTS}` }, to: { path: '^packages/contracts/src/reveal\\.ts$' } },
    { from: { path: `^packages/contracts/|${DOMAIN}|^packages/cloud/src/(http|runtime|processes|auth)/`, pathNot: TESTS }, to: { path: '^packages/contracts/src/reveal\\.ts$', reachable: true } },
  ],
  R13: { from: {}, to: { couldNotResolve: true } },
  R17: { from: { path: '^packages/', pathNot: GENERATED.map((file) => `^${escaped(file)}$`) }, to: { path: '^(features|seams)/' } },
  R18: SURFACE_MATRIX,
  R19: COMPOSED_SEAM_PARTS,
  R21: { from: { path: '^features/[^/]+/ui/' }, to: { path: '^features/[^/]+/domain/', pathNot: VALUES, dependencyTypesNot: ['type-only'] } },
  R22: { from: { pathNot: ['^packages/command-center/e2e/showroom\\.ts$', '^tools/showroom/', TESTS] }, to: { path: '^tools/showroom/' } },
  R23: { from: { path: '^tools/showroom/src/', pathNot: TESTS }, to: { path: WORKSPACE, pathNot: '^tools/showroom/' } },
  R24: { from: { pathNot: '^packages/command-center/(src/kit/|vite\\.config\\.ts$)' }, to: { path: npm('radix-ui|@radix-ui/[^/]+|tailwindcss|@tailwindcss/[^/]+|class-variance-authority') } },
  R25: { from: { path: '^packages/station/|^features/[^/]+/station/|^seams/[^/]+/device/' }, to: { path: '^packages/cloud/' } },
  R26: { from: { pathNot: '^packages/station/src/kit/' }, to: { path: npm('react-native|react-native-web') } },
  R27: { from: { pathNot: '^seams/[^/]+/device/' }, to: { path: '^packages/hardware-android/' } },
  R28: { from: { path: '^packages/station/src/station-entry\\.tsx$' }, to: { path: '^packages/station/src/(demo-[^/]+|sample|fault-switches|testing)\\.tsx?$', reachable: true } },
  R20: { from: { path: `${VALUES}|^packages/contracts/src/(client|market)\\.ts$` }, to: { dependencyTypesNot: ['type-only'], pathNot: [npm('libphonenumber-js/min'), '^packages/contracts/src/(client|market)\\.ts$', VALUES] } },
  // A type-only import is erased, so decider.ts may import `typeof declared` from manifest.ts.
  R14: { from: {}, to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } } },
};

export function depcruiseRules(): readonly { name: string; comment: string; severity: 'error'; from: Edge['from']; to: Edge['to'] }[] {
  return Object.entries(graph).flatMap(([id, edges]) => [edges].flat().map((edge) => ({ name: id, comment: `${rowOf(id).rule} ${fixLine(id)}`, severity: 'error' as const, ...edge })));
}

function rowOf(id: string): RuleRow {
  const row = rules.find((candidate) => candidate.id === id);
  if (row === undefined) throw new Error(`no row ${id} in tools/boundaries/rules.ts`);
  return row;
}

export const fixLine = (id: string): string => `Fix: ${rowOf(id).fix}`;

const say = (id: IdOf<'eslint'>, wrong: string): string => `${id}: ${wrong} ${fixLine(id)}`;

// ---------------------------------------------------------------------------
// ESLint zones. Every source file is in exactly one zone (zones.test.ts), so
// each zone is one block holding every rule for its files, and no two blocks
// configure a rule for the same file: block order cannot matter. Globs are
// minimatch as ESLint applies them, relative to the repository root. A
// message names its rule id first.

const impure = (name: string, wrong: string) => ({ name, message: say('E01', wrong) });
const IMPURE_GLOBALS = [
  impure('Date', 'no clock in domain code.'),
  impure('fetch', 'no network in domain code.'),
  impure('crypto', 'no randomness or id generation in domain code.'),
  impure('process', 'no environment in domain code.'),
  impure('setTimeout', 'no timers in domain code.'),
  impure('setInterval', 'no timers in domain code.'),
  impure('performance', 'no clock in domain code.'),
  impure('console', 'no logging in domain code: a command body may hold personal data (register row 7.6).'),
];
const FETCH_MESSAGE = say('R06', 'no network call here.');
const FETCH_BAN: Linter.RulesRecord = {
  'no-restricted-globals': ['error', { name: 'fetch', message: FETCH_MESSAGE }],
  'no-restricted-properties': ['error', { object: 'globalThis', property: 'fetch', message: FETCH_MESSAGE }],
};
const E2E_FETCH_MESSAGE = say('R06', 'no fetch in a browser test.');
const E2E_FETCH_BAN: Linter.RulesRecord = {
  'no-restricted-globals': ['error', { name: 'fetch', message: E2E_FETCH_MESSAGE }],
  'no-restricted-properties': ['error', { object: 'globalThis', property: 'fetch', message: E2E_FETCH_MESSAGE }],
};
const UI_IMPORTS: Linter.RulesRecord = {
  '@typescript-eslint/no-restricted-imports': [
    'error',
    {
      paths: [{ name: '@makan/cloud', allowTypeImports: true, message: say('R08', 'a value import of @makan/cloud in UI code.') }],
      patterns: [{ group: ['@makan/cloud/*'], message: say('R08', 'an import below the @makan/cloud package root in UI code.') }],
    },
  ],
  'boundaries/type-imports': ['error', { prefer: 'type-imports' }],
};

const PAGES_MESSAGE = say('E07', 'a page draws a look of its own.');
export const PAGES_COMPOSE_KIT: Linter.RulesRecord = {
  'no-restricted-syntax': [
    'error',
    { selector: 'JSXAttribute[name.name=/^(className|style|dangerouslySetInnerHTML)$/]', message: PAGES_MESSAGE },
    { selector: "JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^[a-z]/]:not([name.name=/^(strong|em|br|option)$/])", message: PAGES_MESSAGE },
    { selector: 'ImportDeclaration[source.value=/\\.css$/]', message: PAGES_MESSAGE },
    { selector: 'MemberExpression[property.name=/^(classList|className|style)$/]', message: PAGES_MESSAGE },
    { selector: "CallExpression[callee.property.name='createElement']", message: PAGES_MESSAGE },
  ],
};
const RAW_VALUE = String.raw`-\[[^\]]*(#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|oklch\(|\b\d+(\.\d+)?px\b)`;
const KIT_MESSAGE = say('E08', 'a raw colour or px length in a utility.');
const KIT_USES_TOKENS: Linter.RulesRecord = {
  'no-restricted-syntax': [
    'error',
    { selector: `Literal[value=/${RAW_VALUE}/]`, message: KIT_MESSAGE },
    { selector: `TemplateElement[value.raw=/${RAW_VALUE}/]`, message: KIT_MESSAGE },
  ],
};
const MARKET_MESSAGE = say('E09', 'a page spells a locale, a time zone or an offset, or calls toLocale*.');
/** A locale tag with its region (en-MY, en-CA), an IANA zone or UTC, and an offset written on a time; `\x2F` is the slash, which an esquery regex cannot hold. */
const LOCALE_TAG = String.raw`^[a-z]{2,3}-[A-Z]{2}$`;
const TIME_ZONE = String.raw`^((Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\x2F[A-Za-z_+-]+|UTC|GMT)$`;
const OFFSET = String.raw`T\d\d:\d\d(:\d\d(\.\d+)?)?([+-]\d\d:\d\d|Z)|^[+-]\d\d:\d\d$`;
/**
 * E09 runs as `boundaries/no-restricted-syntax`: the core rule under the name
 * eslint.boundaries.js registers, so a page's LEGACY_MARK (which turns the
 * core rule off for E07) leaves it on, and no zone sets one rule twice.
 */
export const PAGES_USE_MARKET: Linter.RulesRecord = {
  'boundaries/no-restricted-syntax': [
    'error',
    { selector: `Literal[value=/${LOCALE_TAG}|${TIME_ZONE}|${OFFSET}/]`, message: MARKET_MESSAGE },
    { selector: `TemplateElement[value.raw=/${OFFSET}/]`, message: MARKET_MESSAGE },
  ],
  'no-restricted-properties': ['error', ...['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'toLocaleLowerCase', 'toLocaleUpperCase'].map((property) => ({ property, message: MARKET_MESSAGE }))],
};
const ENV_NAME = String.raw`/^(local|test|staging|production)$/`;
/** E14 runs as `boundaries/one-environment-list` (eslint.boundaries.js), in every zone but contracts-client, which holds the list. */
const ENVIRONMENTS_ONCE: Linter.RulesRecord = {
  'boundaries/one-environment-list': [
    'error',
    {
      selector: `ArrayExpression[elements.length=4]${[0, 1, 2, 3].map((i) => `[elements.${String(i)}.value=${ENV_NAME}]`).join('')}`,
      message: say('E14', 'a second list of the four environments.'),
    },
    {
      selector: `TSUnionType[types.length=4]${[0, 1, 2, 3].map((i) => `[types.${String(i)}.literal.value=${ENV_NAME}]`).join('')}`,
      message: say('E14', 'a second union of the four environments.'),
    },
  ],
};
const READS_MESSAGE = say('E13', "a cast of a projection's rows, or a page's own rowsOf or SignedOut.");
const ASSERTION = ':matches(TSAsExpression, TSTypeAssertion)';
/** E13 runs as `boundaries/typed-reads` (eslint.boundaries.js): E07 and E09 already hold no-restricted-syntax and its first alias in the pages zone. */
export const PAGES_READ_TYPED: Linter.RulesRecord = {
  'boundaries/typed-reads': [
    'error',
    { selector: `${ASSERTION} > MemberExpression[property.name='rows']`, message: READS_MESSAGE },
    { selector: `${ASSERTION} > MemberExpression[object.property.name='rows']`, message: READS_MESSAGE },
    { selector: `${ASSERTION} CallExpression[callee.name=/^rows/]`, message: READS_MESSAGE },
    { selector: 'CallExpression[callee.name=/^rows/][typeArguments]', message: READS_MESSAGE },
    { selector: ':matches(FunctionDeclaration, VariableDeclarator)[id.name=/^rowsOf/]', message: READS_MESSAGE },
    { selector: "ClassDeclaration[id.name='SignedOut']", message: READS_MESSAGE },
  ],
};
/**
 * Every page draws with the kit, so LEGACY_PAGES is 0 and no page opens with
 * LEGACY_MARK (E07 off for it). zones.test.ts holds the count of marked files
 * to LEGACY_PAGES, so the hatch stays shut: a page that takes the mark fails
 * that test, and E07's rule no longer offers the mark. The pair stays for the
 * test that keeps the count at 0.
 */
export const LEGACY_MARK = '/* eslint-disable no-restricted-syntax -- E07: not moved to the kit yet (LEGACY_PAGES, tools/boundaries/rules.ts) */';
export const LEGACY_PAGES = 0;

const NO_STRINGIFY: Linter.RulesRecord = {
  'no-restricted-properties': ['error', { object: 'JSON', property: 'stringify', message: say('E06', 'JSON.stringify can carry a personal value past the types.') }],
};
const QUIET_MESSAGE = say('E04', 'logging in the cloud: a body may hold personal data (register row 7.6).');
const QUIET: Linter.RulesRecord = {
  'no-restricted-globals': ['error', { name: 'console', message: QUIET_MESSAGE }],
  'no-restricted-properties': [
    'error',
    { object: 'globalThis', property: 'console', message: QUIET_MESSAGE },
    { object: 'process', property: 'stdout', message: QUIET_MESSAGE },
    { object: 'process', property: 'stderr', message: QUIET_MESSAGE },
  ],
};
const PURE: NonNullable<Zone['rules']> = {
  E01: {
    'no-restricted-globals': ['error', ...IMPURE_GLOBALS],
    'no-restricted-properties': [
      'error',
      { object: 'Math', property: 'random', message: say('E01', 'no randomness in domain code.') },
      ...IMPURE_GLOBALS.map(({ name, message }) => ({ object: 'globalThis', property: name, message })),
    ],
  },
  E02: { 'boundaries/exhaustive-switch': 'error' },
};

export interface Zone {
  readonly id: string;
  readonly files: readonly string[];
  readonly ignores?: readonly string[];
  /** ESLint rules by the row they enforce. */
  readonly rules?: Partial<Readonly<Record<IdOf<'eslint'>, Linter.RulesRecord>>>;
  /** Rules switched off for the zone's material (type tests assert what does not compile). */
  readonly off?: readonly string[];
}

const TEXT_INPUT_MESSAGE = say('E10', 'a TextInput on the station: MakanKeyWedge blocks the input focus on Android, so it could never be typed into.');
const SCAN_KEYS = 'packages/station/src/kit/scan-keys.tsx';
const NO_TEXT_INPUT: Linter.RulesRecord = {
  '@typescript-eslint/no-restricted-imports': [
    'error',
    { name: 'react-native', importNames: ['TextInput'], message: TEXT_INPUT_MESSAGE },
    { name: 'react-native-web', importNames: ['TextInput'], message: TEXT_INPUT_MESSAGE },
  ],
};
const NATIVE_TEXT_MESSAGE = say('E11', "react-native's Text follows the device font size.");
const KIT_TEXT = 'packages/station/src/kit/text.tsx';
const NO_NATIVE_TEXT: Linter.RulesRecord = {
  '@typescript-eslint/no-restricted-imports': [
    'error',
    { name: 'react-native', importNames: ['Text'], message: NATIVE_TEXT_MESSAGE },
    { name: 'react-native-web', importNames: ['Text'], message: NATIVE_TEXT_MESSAGE },
  ],
};
const EMULATOR_TYPE_MESSAGE = say('E12', "a seam typed by its emulator: the emulator's test controls are not the device's.");
const NO_EMULATOR_TYPES: Linter.RulesRecord = {
  'no-restricted-syntax': ['error', { selector: "TSIndexedAccessType[objectType.typeName.name='Emulators']", message: EMULATOR_TYPE_MESSAGE }],
};
/** The laptop demo and the test harness of the station app: they drive the emulators themselves. */
const STATION_DEMO = ['packages/station/src/demo-*.ts', 'packages/station/src/kit/demo.tsx', 'packages/station/src/testing.tsx'];
const PACKAGE_TESTS = ['packages/*/src/**/tests/**', 'packages/*/tests/**'];
/** A feature or seam surface's tests (tools/features/layout.json `testDir`); e2e specs are the e2e surface itself. */
const FEATURE_TESTS = ['features/*/*/tests/**', 'seams/*/*/tests/**'];
const TESTS_ZONE = [...PACKAGE_TESTS, ...FEATURE_TESTS];

const CONTRACTS_CLIENT = 'packages/contracts/src/client.ts';

const ZONES: readonly Zone[] = [
  {
    id: 'pure',
    files: ['packages/contracts/src/**', 'packages/domain/src/**', 'features/*/domain/**', 'seams/*/port/**'],
    ignores: [...TESTS_ZONE, '**/*.type-test.ts', 'packages/contracts/src/testing*.ts', CONTRACTS_CLIENT],
    rules: { ...PURE, E06: NO_STRINGIFY },
  },
  { id: 'contracts-client', files: [CONTRACTS_CLIENT], rules: { ...PURE, E06: NO_STRINGIFY } },
  { id: 'pure-testing', files: ['packages/contracts/src/testing*.ts'], rules: PURE },
  { id: 'tests', files: TESTS_ZONE, ignores: ['**/*.type-test.ts'], rules: { R06: FETCH_BAN } },
  {
    id: 'type-tests',
    files: ['**/*.type-test.ts'],
    off: ['@typescript-eslint/no-unused-vars', '@typescript-eslint/no-unsafe-assignment', '@typescript-eslint/no-meaningless-void-operator', '@typescript-eslint/no-unnecessary-type-parameters'],
  },
  { id: 'ui-kit', files: ['packages/command-center/src/kit/**', 'packages/command-center/src/main.tsx', 'packages/command-center/src/site/main.tsx', 'packages/command-center/src/stock-station/main.tsx'], ignores: ['packages/command-center/src/kit/api.ts', ...TESTS_ZONE, '**/*.type-test.ts'], rules: { R06: FETCH_BAN, R08: UI_IMPORTS, E08: KIT_USES_TOKENS } },
  { id: 'ui-pages', files: ['packages/command-center/src/*', 'packages/command-center/src/site/*', 'packages/command-center/src/stock-station/*', 'features/*/ui/**'], ignores: ['packages/command-center/src/main.tsx', 'packages/command-center/src/site/main.tsx', 'packages/command-center/src/stock-station/main.tsx', ...TESTS_ZONE, '**/*.type-test.ts'], rules: { R06: FETCH_BAN, R08: UI_IMPORTS, E07: PAGES_COMPOSE_KIT, E09: PAGES_USE_MARKET, E13: PAGES_READ_TYPED } },
  { id: 'ui-network', files: ['packages/command-center/src/kit/api.ts'], rules: { R08: UI_IMPORTS } },
  { id: 'browser-node', files: ['packages/command-center/e2e/**', 'packages/command-center/*.config.ts', 'features/*/e2e/**'], rules: { R06: E2E_FETCH_BAN } },
  { id: 'seam-adapters', files: ['seams/*/adapters/**'], ignores: FEATURE_TESTS },
  { id: 'cloud-store', files: ['packages/cloud/src/store/**'], rules: { R06: FETCH_BAN, E04: QUIET } },
  {
    id: 'cloud-quiet',
    files: ['packages/cloud/src/**', 'features/*/cloud/**'],
    ignores: ['packages/cloud/src/store/**', 'packages/cloud/src/main.ts', ...FEATURE_TESTS],
    rules: { R06: FETCH_BAN, E04: QUIET, E06: NO_STRINGIFY },
  },
  {
    id: 'app',
    files: ['packages/cloud/src/main.ts', 'packages/cli/src/**', 'packages/emulators/src/**', 'seams/*/emulator/**'],
    ignores: ['packages/cli/src/targets/cloud.ts', ...TESTS_ZONE],
    rules: { R06: FETCH_BAN },
  },
  { id: 'cli-network', files: ['packages/cli/src/targets/cloud.ts'] },
  // The one station file that calls fetch: the cloud link's HTTPS adapter (station sync, fnb-pos docs/spec/station-sync.md 1.1).
  { id: 'station', files: ['packages/station/src/**', 'features/*/station/**', 'seams/*/device/**', 'packages/hardware-android/src/**'], ignores: [SCAN_KEYS, KIT_TEXT, ...STATION_DEMO, ...TESTS_ZONE, '**/*.type-test.ts', 'seams/cloud-link/device/index.ts'], rules: { R06: FETCH_BAN, E10: NO_TEXT_INPUT, E11: NO_NATIVE_TEXT, E12: NO_EMULATOR_TYPES } },
  { id: 'station-demo', files: STATION_DEMO, rules: { R06: FETCH_BAN, E10: NO_TEXT_INPUT, E11: NO_NATIVE_TEXT } },
  { id: 'station-cloud-link', files: ['seams/cloud-link/device/index.ts'], rules: { E10: NO_TEXT_INPUT, E11: NO_NATIVE_TEXT, E12: NO_EMULATOR_TYPES } },
  // The laptop browser's key-wedge fallback: the station's one text field, never drawn on Android (follow-up: pos-scanner-single-path).
  { id: 'station-scan-keys', files: [SCAN_KEYS], rules: { R06: FETCH_BAN, E11: NO_NATIVE_TEXT, E12: NO_EMULATOR_TYPES } },
  { id: 'station-kit-text', files: [KIT_TEXT], rules: { R06: FETCH_BAN, E10: NO_TEXT_INPUT, E12: NO_EMULATOR_TYPES } },
  { id: 'cli-checks', files: ['packages/cli/checks/**', 'features/*/checks/**'], ignores: FEATURE_TESTS, rules: { R06: FETCH_BAN } },
  { id: 'tools', files: ['tools/*/src/**', 'tools/*/*.ts'] },
  { id: 'showroom-page', files: ['tools/showroom/page/**'], rules: { E09: PAGES_USE_MARKET } },
  { id: 'repo-config', files: ['*.js', '*.ts', '*.mjs', '*.cjs', 'tools/*/*.js', 'tools/*/*.mjs', 'tools/*/*.cjs', 'packages/hardware-android/*.cjs', 'packages/station/*.cjs'] },
];

/** E14 holds in every zone, a new one included, but the one that declares the list. */
export const zones: readonly Zone[] = ZONES.map((zone) => (zone.id === 'contracts-client' ? zone : { ...zone, rules: { ...zone.rules, E14: ENVIRONMENTS_ONCE } }));

/** Rules whose options are lists of independent entries: two rows of one zone may each add theirs. */
const LISTS = new Set(['no-restricted-globals', 'no-restricted-properties', '@typescript-eslint/no-restricted-imports']);

/** One block per zone with rules; any other rule key set by two rows of one zone is a table error. */
export function eslintBlocks(list: readonly Zone[] = zones): Linter.Config[] {
  return list.flatMap((zone) => {
    const merged: Linter.RulesRecord = Object.fromEntries((zone.off ?? []).map((rule) => [rule, 'off']));
    for (const [id, entries] of Object.entries(zone.rules ?? {})) {
      for (const [rule, config] of Object.entries(entries)) {
        const earlier = merged[rule];
        if (earlier === undefined) merged[rule] = config;
        else if (LISTS.has(rule) && Array.isArray(earlier) && Array.isArray(config)) merged[rule] = [...earlier, ...config.slice(1)];
        else throw new Error(`zone ${zone.id}: ${rule} is configured twice (${id})`);
      }
    }
    if (Object.keys(merged).length === 0 || zone.files.length === 0) return [];
    return [{ name: `boundaries/${zone.id}`, files: [...zone.files], ...(zone.ignores && { ignores: [...zone.ignores] }), rules: merged }];
  });
}

/** The row an ESLint message enforces: the id its message starts with, else the zone's row for that rule. */
export function eslintRowOf(zone: Zone, ruleId: string, message: string): string | undefined {
  const named = /\b([ERTV]\d\d):/.exec(message)?.[1];
  if (named !== undefined) return named;
  return Object.entries(zone.rules ?? {}).find(([, entries]) => ruleId in entries)?.[0];
}
