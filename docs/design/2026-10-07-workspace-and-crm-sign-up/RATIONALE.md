# makan-os week 1: workspace, envelope and store, feature module, CRM sign-up

The synthesized design of the architect arena: candidate 2 as the base, with
five grafts from candidate 1 and the cross-judge. The type sketch was under
`sketch/`, laid out as the repository would be; it was deleted on 2026-10-10
once built, because a design copy of the code goes stale and misleads (it is in
git history at 0088af4). The code is the design now; the reconciliation
sections below record only where it differs from what this file says. `verify/`
compiles the kit and the `crm` feature under strict tsc and proves the
load-bearing type claims with negative tests (see "Verification").

## Problem

Build the first code of an empty repository so that the CRM demo of 19 October
runs (sign-up on a staging address over SMS, one voucher per verified phone,
members in the command center) and so that every later feature copies the
skeleton it leaves behind. The constraints that make the shape non-obvious:
the log is the only durable business record and holds no personal data (ADR
0005 A, Q5.2 b, register 7.5), yet a sign-up is nothing but personal data and
its one invariant, one voucher per phone, keys on a phone; deciders are pure
`(state, command) -> events` with no clock, randomness or database (ADR 0011
D1), yet a one-time code is random, expires and must be sent; the public page
must not tell a stranger which phones are members; the manifest must be typed
against the folder's own unions and the CLI derived from it with no CLI
fields in it (CLI standard s2); one domain package runs on the station and in
the cloud, so nothing in it may know a database or a UI; and the cloud is the
single writer of the group stream while serving concurrent HTTP requests.

## Usage (caller's view)

**A feature author** writes one folder and one line in the registry.
`features/crm/` holds `commands.ts`, `events.ts`, `records.ts`,
`projections.ts`, `decider.ts`, `process.ts`, `manifest.ts`, `index.ts`,
`FEATURE.md`, `tests/`. `records.ts` is new relative to the proposal's shape:
it is the one file that names personal data. The manifest declares, per
command, what it emits and what it refuses:

```ts
export const declared = declareFeature(commands, events)({         // checked against the folder's tuples
  name: 'crm', pillar: 'CRM', intent: '...',
  commands: {
    'start sign-up': { command: StartSignUp, emits: ['sign-up code requested'], refuses: ['too many codes'] },
    join: { command: Join, emits: ['member joined', 'consent recorded', 'voucher issued', 'sign-up code rejected'],
            refuses: ['unknown challenge', 'notice outdated', 'challenge used', 'no code sent', 'code expired', 'too many attempts', 'already a member'] },
    /* ... */                                                         // omit a kind: compile error; add a stray one: compile error
  },
  events: { 'member joined': MemberJoined, /* ... */ },
});
export const manifest = defineFeature(declared, { decider, records, projections, processes, seams: [oneTimeCode], consumes: [] });
```

The decider is one handler per command, typed from `typeof declared`. A
handler names its state in `load` and may only emit and refuse what the
manifest declares for its command:

```ts
const { on, define } = deciderFor<typeof declared, CrmRecordKind>();
export const decider = define({
  join: on('join', {
    load: (c) => ({ challenge: record(phoneChallenge, c.body.challengeId), settings: row(crmSettings, GROUP_ROW) }),
    decide(state, c) {
      if (!state.challenge) return refuse('unknown challenge');
      // ... expiry, attempts
      if (hashSignUpCode(c.body.challengeId, c.body.code) !== state.challenge.codeHash)
        return accept([SignUpCodeRejected.emit({ challengeId, attempt }, {})], [write(phoneChallenge, challengeId, { attempts: attempt })]);
      if (state.challenge.memberOfPhone !== null) return refuse('already a member');
      const memberId = recordIdOf(c.commandId);
      return accept(
        [MemberJoined.emit({ memberId, challengeId, source, nameGiven, birthdayGiven }, {}), ConsentRecorded.emit(/*...*/), VoucherIssued.emit(/*...*/)],
        [write(memberRecord, memberId, { phone: state.challenge.phone, name, birthday }), write(phoneChallenge, challengeId, { consumedBy: c.commandId, memberOfPhone: memberId })],
      );
    },
  }),
  /* one `on(...)` per command; a missing one is a missing property */
});
```

**The public page** (a `customer` actor, no session) calls two derived routes
with a command id per tap:

```ts
await command(groupId, 'crm', 'start-sign-up', { phone, source }, commandId1);          // -> events[0].payload.challengeId, same answer for members and strangers
await command(groupId, 'crm', 'join', { challengeId, code, name, birthday, consent }, commandId2);
// accepted with `member joined` | accepted with `sign-up code rejected` (N tries left) | refused: one of join's declared refusals
```

**Joel at the terminal**, the week-1 milestone sentence as commands:

```
pos crm start-sign-up --phone 0123456789 --source poster-a --emulator        # events: sign-up code requested { challengeId }; the emulator "sends" 100000
pos crm join --challenge-id 0192... --code 100000 --from consent.json --emulator   # events: member joined, consent recorded, voucher issued
pos crm start-sign-up --phone 0123456789 --source poster-b --emulator        # same answer as a stranger gets; a code is sent
pos crm join --challenge-id 0192... --code 100001 --from consent.json --emulator   # exit 1: refused, already a member
pos crm show members --emulator
pos crm drill send-sign-up-code --scenario gateway-down --emulator
pos crm verify --emulator                                                    # the checks in packages/cli/checks/crm
pos crm verify --cloud https://staging.example --group ci-sandbox            # post-deploy smoke
```

**An agent** runs `feature-context crm` and reads the map in
`tools/feature-context/crm.example.txt`: every command with its fields (which
are personal), what it emits, what it refuses and the state its handler
loads; every event with scope and version; the records with identity and
retention; the projections and what they consume; the process with its
scenarios and fallback; importers, consumers, checks, and FEATURE.md verbatim.

## Shape

### Data structures first

**Envelope** (`contracts/src/envelope.ts`). One `StoredEvent` type derived from
the kind's `KindTraits` `{ scope, stationRaised, salePath, money }`: an
outlet-scoped kind carries `outletId` and `businessDay`, a station-raised kind
carries `stationId`, a sale-path kind carries the tax identity snapshot, a
money kind carries the money-rules version, and on any other kind the field is
`never`. The decider emits `Emitted` (kind, version, payload, scope fields);
the executor stamps the rest (`eventId`, `streamId`, `commandId`, `actor`,
`eventTime`); the store adds `sequence` and `recordedTime`. Ids are branded
zod schemas; `StreamId = GroupId | StationId` literally, per ADR 0012 D1.

**Personal data** (`contracts/src/personal.ts`, `kit/record.ts`). A
`personal()` marker brands a zod schema and its output type, keeping the
schema's own brand (`personal(Phone)` is `Personal<Phone>`). `defineEvent` and
`defineProjection` refuse a payload or row schema with a personal field, at
any depth, with an error that names the rule; `pos manifest audit` repeats the
check on the runtime schemas. A **record** (`defineRecord`) is the
group-scoped, erasable, not-rebuildable store of ADR 0005 Q5.2 (b). CRM has
two: `phone challenge { phone (identity), source, memberOfPhone, requestedAt,
codeHash, codeSentAt, attempts, consumedBy }`, deleted 24 hours after its last
write, and `member { phone (identity), name?, birthday? }`, kept until erased.
The log refers to them by `challengeId` and `memberId`, the record ids.

**Identity keys** (`cloud/src/store/identity-key.ts`, `schema.sql`). The store
never indexes a plaintext phone. A record's identity index is unique on
`(group, record, identity_key)`, where the key is HMAC-SHA256 over the group,
the record kind and the identity fields, with a secret only `cloud` holds.
An erasure can delete a member's data and keep the key, so one voucher per
phone survives erasure if Joel allows it.

**Decision = events + record writes, typed per command** (`kit/decider.ts`). A
handler returns `accept(events, records)` or `refuse(refusal)`. The return
type is narrowed by the manifest: events of the kinds the command `emits`,
refusals from the list it `refuses`, writes to the feature's record kinds
with `set` checked against each record's schema. Record writes ride on the
accepted decision and are applied in the same transaction as the append, so
personal data is written only when the domain accepted the command carrying
it, and the decider stays pure (it returns a description of a write). The
refusals of all commands are the feature's closed list: the page switches on
it exhaustively, the CLI returns it as exit-1 data, the checks may assert only
declared refusals (audit rule 4).

**State is loaded per handler** (`kit/decider.ts` `load`). A handler names
what it decides on: `row(projection, key)`, `record(kind, id)` or
`recordByIdentity(kind, identity)`. The store resolves the spec inside the
transaction, under the stream lock, the identity lookup through the HMAC key.
The decider can therefore read a record by phone without knowing the secret,
and no shell step runs before the decision. Projection rows used as state
(`members`, `crm-settings`) are registered projections with the kit's rebuild
and equality test (ADR 0005 A.5). Settings are events (`crm settings changed`),
because consent cites a notice version and the history of versions belongs in
the log.

**The sign-up flow** keeps the code and the phone out of the log:

1. `start sign-up { phone, source }` loads the challenge and the member held
   by that phone. It refuses only `too many codes` (the trailing-hour list on
   the challenge). Otherwise it writes the challenge (a new one takes the
   command's id through `recordIdOf`; an open one is re-armed under its id,
   which voids the old code) with `memberOfPhone` set, and emits `sign-up code
   requested { challengeId, source, channel }`. The answer is the same for a
   member's phone and a stranger's, and the code is always sent.
2. The process `send-sign-up-code` reads the phone from the challenge, the
   **adapter generates the code** (randomness is an effect), the process hashes
   `sha256(challengeId:code)` and issues `record sign-up code delivery
   { challengeId, delivery }` with the hash in the command. The decision
   writes the hash and `codeSentAt` to the challenge and emits `sign-up code
   sent { challengeId, channel }`, no hash. On a throw or a timeout the
   dispatcher issues the process's `fallback` (`not delivered`, `timed out`)
   and the cursor advances.
3. `join { challengeId, code, name?, birthday?, consent }` has **no phone
   field**. A wrong code is accepted as `sign-up code rejected` with the
   attempt count written to the challenge, so it persists. A right code for a
   phone that is a member is refused `already a member`, by then to the phone's
   owner. Otherwise the member id is the join command's id, the member record
   is written from the challenge's phone, and the challenge is consumed.

One voucher per phone has three holders, each with its own data: the
challenge's identity (one open challenge per phone, so one path to a member),
the decider (`memberOfPhone`, `consumedBy`, one `voucher issued` per member),
and the member record's unique identity key as the backstop (a second member
for a phone rolls the transaction back).

### Flow through the signatures

`http/commands.ts` (one route per registry command) -> `auth/actor.ts` ->
`GroupRuntime.execute` -> parse the command's `schema`; actor kind allowed?;
`store.withGroupStream(group, tx)` { replay if `commandId` seen; `tx.load`
the handler's spec; `decide`; stamp; `append`; `writeRecords`; `project` } ->
`Outcome` -> dispatcher wakes -> `process.react` from a per-process cursor
(or `fallback`) -> `execute` again as `system` with a derived command id.
Three files to trace a command end to end (`group-runtime.ts`, the feature's
`decider.ts`, `pg-store.ts`). No per-feature file in `cloud`.

### Where the knowledge lives

| Module | Hides | Exposes |
| --- | --- | --- |
| `contracts` (kit) | The envelope rules, the personal marker, manifest and decider typing, rebuild and equality | `define*`, `declareFeature`, `deciderFor`, `accept`/`refuse`/`write`, `row`/`record`/`recordByIdentity`, `recordIdOf` |
| `domain/features/crm` | The sign-up state machine, consent, the voucher rule, which data is personal | `crm` manifest and four event kinds through `index.ts` |
| `cloud/store` | Per-stream lock and sequencing, envelope columns, idempotent ingest with gap handling, projection rows, state loading, HMAC identity index, erasure and sweep | `withGroupStream`, `ingest`, `readStream`, `readGroup`, `projections`, `records` |
| `cloud/runtime` | Validation, authorisation by actor kind, idempotent execute, the transaction choreography | `execute`, `query` |
| `cloud/processes` | Cursors, at-least-once, derived command ids, timeouts and fallback, the record sweep | `runOnce`, `start` |
| `cli` | Schema -> flags, targets, envelope and exit codes, the audit | `pos` |
| `tools/boundaries` | Import-path rules (dependency-cruiser) and impure globals (eslint) | two config files |
| `tools/feature-context` | Manifest + ts-morph join, deterministic rendering | `feature-context <feature>` |

Interface depth, judged: `GroupRuntime` is two methods and every caller (page,
command center, CLI, dispatcher, Playwright) uses only those. Feature two adds
a folder and a registry line and nothing in `cloud`. `Store` has eight members and
its transaction handle seven, because the runtime composes append, state
loading, projections and records inside one transaction. `Decision` adds one field (`records`) to the
canonical `(state, command) -> events` and in exchange removes every other
place personal data could be written.

### Boundaries

Three layers, each for what the others cannot see. Package `exports` maps
make a deep import into another package unresolvable (`@makan/domain` exports
`.`, `./features/*` to each `index.ts`, and `./seams/*`), so the index-only
rule holds structurally for every other package. dependency-cruiser owns
import paths: a relative deep import between features inside `domain`, a
database, clock library, network client, hardware SDK or UI in `domain` or
`contracts`, an SDK outside `cloud/src/adapters`, the identity-key module
outside the cloud store, `cashier` from core. ESLint bans impure globals in
`domain` and `contracts` (`Date`, `fetch`, `crypto`, `process`, timers,
`console`, `Math.random`) with a message that says what to do instead.
eslint-plugin-boundaries is not used: its element rules restated
dependency-cruiser's.

### What the system deliberately does not do

No pg-boss, no broker, no second store implementation: PGlite and server
Postgres run the one `pgStore`. No per-feature HTTP handler, binding file, CLI
subcommand or agent tool: all are derived from the registry. No resolver step
before the decision: lookups are `load` entries. No `redeemed` voucher state,
`identify` or `redeem` command, or visits projection until weeks 5 to 6; they
are named in `FEATURE.md` with the event kinds they will add.

### Workspace

pnpm, Node 24, TypeScript project references, `catalog:` pins. Packages:
`contracts`, `domain`, `emulators`, `cloud`, `command-center`, `cli`;
`tools/boundaries`, `tools/feature-context`; slots in `packages/SLOTS.md`
(`station`, `hardware-android`, `support`, `plugins`, `manager`, `cashier`).
`contracts` holds the kit and the shared primitives and knows no feature; the
feature's own zod schemas live beside its decider in `domain`. CI
(`.github/workflows/ci.yml`) on every commit, with a Postgres 17 service:
typecheck, lint, vitest (deciders, projections, processes on the emulator,
store contract on PGlite), the store contract on Postgres, `pos manifest
audit`, `pos crm verify --emulator`, help snapshot, feature-context snapshots,
Playwright. After a deploy to staging: `pos crm verify --cloud staging
--group ci-sandbox`.

### Verification

`verify/` is a throwaway npm package (typescript 5.9.3, zod 4.6.5,
@noble/hashes 2, libphonenumber-js) that compiles `contracts/src` and
`domain/src` (tests excluded) in place, with the sketch's own compiler options
(strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`,
`verbatimModuleSyntax`), plus `type-tests/claims.ts`: 16 `@ts-expect-error`
lines, each of which must be used, proving that a manifest missing a command
or event kind fails, a stray command or event kind or an undeclared `emits`
entry fails, a handler emitting an undeclared kind or refusing an undeclared
refusal fails, a record write's `set` is checked against its record, loaded
state is typed (not `any`), a personal field in an event payload (also nested
and optional) or a projection row fails, an `outletId` or `businessDay` on a
group-scoped kind fails, and `join`'s body has no phone. Run:
`cd verify && npx tsc -p tsconfig.json --noEmit`. Candidate 2 as written
failed the same compile with 66 errors; the fixes are in the kit typing listed
under "Synthesis decision".

## Synthesis decision

**Base: candidate 2**, for interface depth: one `GroupRuntime.execute/query`,
HTTP routes and CLI derived from the registry, no per-feature shell code.
Candidate 1 needed a per-feature binding file, bespoke public routes and wire
types restated in `contracts/http.ts`, and wrote its challenge row (with the
plaintext phone) before the decision. Scores (synthesizer / judge, C1 then C2):
log 4/4 vs 4/4; narrowing 5/5 vs 4/4; CRM invariants 4/4 vs 2/3; depth 3/3 vs
4/4; verification 5/5 vs 5/5; shippable 3/3 vs 4/4.

**Convergence, shipped as consensus:** trait-derived envelope with business day
on outlet-scoped kinds only; decision = accept(events, records) | refuse as
the single exit for personal data, `Personal` refused in event and projection
types; generic JSONB projection rows double as decider state; per-group
`stream_heads` row lock and command-id idempotency; zod schemas in the feature
folder; PGlite for the emulator, server Postgres for staging; no phone
pseudonym in events.

**Grafts:**

1. **Code and phone out of the log** (C1, reworked into C2's record model): a
   `phone challenge` record written by the `start sign-up` decision; events
   carry only `challengeId`; the process hands the code hash back in a command
   and the decision stores it; `join` has no phone field; a wrong code is an
   accepted `sign-up code rejected`; the member record is written only at
   `join`. Dropped with it: C2's member-record-before-verification,
   `purgeUnreferenced`, the `request`/`command` split and the `resolve` hook.
2. **No membership enumeration from the public page** (the judge's catch):
   `start sign-up` answers alike and always sends; only `join` with the right
   code reveals "already a member". Cost: one SMS per repeat sign-up.
3. **Typed emits and refusals per command** (C1): declared on the manifest,
   enforced on the decider's return type; one closed refusal list for page,
   CLI and checks. Fallback if agents find the errors unreadable: the
   proposal's runtime emitted-kinds test, decided in the first two days.
4. **Structural index-only imports** via package `exports`; ESLint bans impure
   globals with messages; eslint-plugin-boundaries dropped; Postgres in CI on
   every commit; post-deploy `pos crm verify --cloud staging --group
   ci-sandbox` (C1).
5. **HMAC phone key** (C1): identity index unique on `(group, phone_key)`, key
   held only by `cloud`; erasure can keep the key (open question).

**Kept from C2 against C1:** the per-process cursor dispatcher, not pg-boss, in
week 1 (the process never blocks: timeout, then `fallback`, then advance);
`StreamId = GroupId | StationId` literally; settings as events.

**Rejected:** C1's per-feature cloud bindings and bespoke routes; C2's code
hash in the log; C2's `already a member` answer on `start sign-up`.

**What the grafts cost in the base, found while folding them in:**

- Dropping `resolve` (graft 1) left no way to find a record by phone before
  the decision, and the decider cannot compute the HMAC key (graft 5). The fix
  is a kit primitive: `load` entries that read records by id or by identity,
  resolved by the store under the lock.
- Per-phone rate limiting cannot live in a projection (that would need the
  phone or a pseudonym in events). So a challenge is one per phone and
  re-armed on repeat requests; only the first request's command id names it.
  This refines graft 1's "challenge id minted from the command id".
- Typed returns per command (graft 3) do not fit one `decide` with a `switch`:
  the decider became one handler per command (`deciderFor().on/define`), and
  the manifest became two steps in one file (`declareFeature`, then
  `defineFeature`), with `decider.ts` importing the declaration's type only.
- "Never blocks" (kept C2 dispatcher) needed a concrete hook: `fallback` on
  every process.
- Compile fixes to C2's kit: `NoPersonal` as a constraint was circular and
  mangled branded ids (now a parameter check that passes primitives through);
  `AnyRecordKind` was unassignable from any real record; `personal()` dropped
  the inner brand; a `Handler<crm, 'join'>` was unrelated to `Handler<any,
  string>` under variance, so the registry holds a structural `AnyHandler`.

## Tradeoffs accepted

- We accept one paid SMS per repeat sign-up of an existing member in exchange
  for a public page that cannot be used to test which phones are members.
- We accept the plaintext phone of a non-member in the `phone challenge`
  record for up to 24 hours after its last write in exchange for a code check
  that is a pure decision with persisted attempts.
- We accept a `records` field on `Decision`, a deviation from the proposal's
  `(state, command) -> events`, in exchange for exactly one write path for
  personal data, conditioned on acceptance, in the same transaction.
- We accept the decider reading personal record fields in its state (the
  challenge's phone, to copy into the member record) in exchange for no shell
  step before the decision. The types stop a personal field in an event
  schema, not a personal value copied into a plain string field; see the risks.
- We accept handlers per command and a two-step manifest in place of one
  `switch` in exchange for undeclared emissions and refusals being compile
  errors, with the error reported on the handler's `decide`.
- We accept an HMAC secret that cannot be rotated for erased-but-kept identity
  keys in exchange for one voucher per phone surviving erasure.
- We accept the cloud's `events` table taking both group and station streams
  in exchange for one ingest and one projection fold.
- We accept a per-group `select for update` on `stream_heads` instead of
  optimistic retry, because one writer per stream is the invariant (ADR 0005
  A.2) and the lock makes it literal; contention is one group.
- We accept PGlite as the test and emulator Postgres in exchange for one store
  implementation; the store contract runs on Postgres 17 on every commit as
  the hedge against drift.
- We accept the one-time code adapter possibly sending twice across a cloud
  restart (at-least-once dispatcher, adapter-side dedupe window) in exchange for
  no broker and no job scheduler in week 1.
- We accept zod schemas in `domain` (the ADR 0011 wording puts them in
  `contracts`) in exchange for the manifest being typed against the folder's
  own unions.

## Alternatives considered

- **One-time code as a shell service** (`cloud/phone-verification` with a
  challenge table; domain sees only a verified phone). Hides the code
  lifecycle, but the first feature would prove no process manager, no seam
  drill and no `pos crm drill`, and the sign-up's audit (codes sent, cost,
  abuse) would live outside the log. The record-based challenge keeps those and
  still keeps secrets out of the log.
- **C1's challenge store in the shell** (written before the decision, verified
  in its own transaction). Lost: a write before the decision contradicts
  "records are the only exit", and it needs per-feature bindings in `cloud`.
- **C2's code hash in the log.** Lost: a log reader could brute-force a
  six-digit code while it is live, and the log is kept seven years.
- **C2's member record at `start sign-up` with a janitor.** Lost: every phone
  that ever asked for a code became a member-shaped record; the challenge
  record holds that data for a day instead.
- **A new challenge per request.** Lost: the per-phone rate limit then needs a
  phone-keyed counter somewhere, and old codes stay valid beside new ones.
- **Keyed HMAC of the phone in the event** as the dedupe key. Lost on "no
  personal data at all": a keyed pseudonym is personal data to the key holder.
- **Runtime emitted-kinds test instead of typed returns.** Kept as the
  fallback if the compile errors read badly for agents.
- **eslint-plugin-boundaries beside dependency-cruiser.** Lost: two rule sets
  for one graph; `exports` maps now do the cross-package part structurally.
- **Projection rows as per-projection SQL tables.** Lost for v0: a generic
  `(group, projection, key) -> jsonb` table gives every projection rebuild and
  equality for free; a SQL-backed projection is a second adapter behind the
  same `Projection` interface when a report needs it.
- **Manifest in `contracts`, decider in `domain`.** Lost: the manifest must be
  typed against the folder's own unions and sit beside them.

## Implementation reconciliation

Unit 1 (workspace, kit, `crm`, tests, boundary lint), 2026-10-07. Where the
code differs from the sketch (deleted 2026-10-10), and why.

**The design was wrong in these places:**

- **Runtime import cycle in `crm`.** `commands.ts` imported `CrmSettings` from
  `projections.ts`, which imports `commands.ts`; `events.ts` and
  `projections.ts` closed a second cycle the same way. tsc accepts that, so
  `verify/` passed, but at runtime one module of the cycle is still undefined
  while the other loads (vitest: "Cannot read properties of undefined
  (reading 'nullable')"). The `CrmSettings` schema moved to `commands.ts`,
  which imports nothing else from the folder; `DEFAULT_CRM_SETTINGS` stays in
  `projections.ts`. `no-circular` now catches a value-import cycle (see below).
- **`no phone on record` was unreachable.** The process reports it when the
  challenge was swept before the send, but `record sign-up code delivery`
  refused `unknown challenge` before looking at the delivery. A failed delivery
  is now accepted (`sign-up code not delivered`) whether or not the challenge
  exists, so every send attempt is in the log; a `sent` delivery for a missing
  challenge is still refused `unknown challenge`. FEATURE.md says so.
- **`members.consent` is nullable.** `member joined` creates the row and
  `consent recorded`, in the same commit, fills it in. `apply` must return a
  valid row after every event, so the row between the two has no consent. The
  committed row always has it. `withdraw consent` reads
  `consent?.channels[channel] !== true`.
- **The ESLint domain bans did not apply.** In the sketch's
  `eslint.config.js` the network block came after the domain block, and a
  later `no-restricted-globals` replaces an earlier one for the same file: in
  domain and contracts only `fetch` was banned, not `Date`, `crypto`,
  `process`, timers or `console`. The domain block is now last. A probe file
  using each global was reported on every line, then deleted.
- **dependency-cruiser matched nothing it was meant to.** Rules match the
  resolved path (`node_modules/.pnpm/zod@4.6.5/node_modules/zod/index.js`), not
  the bare name, so `^(zod|...)$` allowed nothing (every domain import broke
  `domain-is-pure`) and the SDK lists forbade nothing. The allowlist regex
  `(/.*)?$` was also refused as unsafe. Rewritten with an `npm(names)` helper
  matching both an installed and an unresolved package. Workspace packages did
  not resolve until the resolver was told to follow `exports` to `.ts`
  sources. Excluding `dist/` everywhere also dropped vitest's own files, so the
  exclude names only workspace `dist/` and `.tsbuild/`. Every rule was proven
  with a probe violation (deep feature import, `vitest` and `node:crypto` in
  domain, `@makan/emulators` in domain, `axios` in emulators, a value-import
  cycle), then the probes were deleted.
- **`tsc -b --noEmit` does not work with project references** (TS6310:
  referenced project may not disable emit). The base config now has
  `emitDeclarationOnly` (packages run from their `.ts` sources, so only the
  declarations references read are emitted) and drops `sourceMap`;
  `typecheck` is `tsc -b`.

**Changed in the implementation, same design:**

- *Test projects.* Each package with tests has a `tsconfig.test.json` that
  references its source project. Without it `domain` (whose process tests
  import `@makan/emulators`) and `emulators` (which implements a `domain`
  seam) would reference each other. The workspace cycle is dev-only, and pnpm
  warns about it on install; no module cycle exists.
- *Type claims.* `verify/` is gone. `claims.ts` (16 `@ts-expect-error`) and
  `known-gap.ts` live in `packages/domain/type-tests`, a project of the
  solution, so `pnpm typecheck` fails on an unused directive (checked by
  adding one).
- *Matchers.* `@makan/contracts/testing` stays free of any runner and exports
  `decisionMatchers`; `@makan/contracts/testing/vitest` registers them and
  declares their types (`import '@makan/contracts/testing/vitest'` in a test).
  New helpers: `fixtureStream` and `storedEvent` (the sketch's process test
  left "envelope fields filled by the fixture helper"). `given` runs the checks
  the runtime will run: body parse, actor kind, declared emits and refusals,
  payload parse, every written record parses against its schema.
- *The projection contract* folds incrementally commit by commit (events
  sharing a command id), reading each row back from JSON through the row
  schema and handing it to `apply` frozen; it fails on a mutated row, a row
  that does not survive JSON, a row its schema rejects, a missing consumed
  kind, or any difference from `rebuild`.
- *Time.* `minutesBetween` and `addDays` moved from private functions in
  `crm/decider.ts` to `contracts/src/instant.ts`: integer calendar math on RFC
  3339 strings, because the lint bans `Date` in domain and contracts, and every
  later feature needs the same two functions.
- *Kit additions.* `rowKeyOf` (the one routing rule: `keyOf` and `apply` see
  only consumed kinds, for the rebuild, the tests and the store's fold to
  come); `canonicalIdentity` (the identity string the store's HMAC and the test
  helper share); `declareFeature` repeats its type check at runtime for a
  declaration that came through a cast. `deciderFor()` returns arrow
  functions and `on`'s handler parameter uses property signatures, because
  callers destructure them (`unbound-method`).
- *zod 4 deprecations.* `z.string().uuid()` and `.datetime()` became `z.uuid()`
  and `z.iso.datetime()`; `no-deprecated` is in `strictTypeChecked`.
- *Lint wiring.* ESLint 10, not 9 (9 is end of life). ESLint 10 takes the
  config file nearest each linted file, so `tools/boundaries/eslint.config.js`
  would have governed its own folder without parser options; it is
  `eslint.boundaries.js`, imported by the root `eslint.config.js`, which adds
  the type-aware parser projects. Added dependency-cruiser rules:
  `domain-imports-only-contracts`, `contracts-knows-no-feature`,
  `no-unresolvable`; tests may import their runner; `no-circular` ignores
  type-only edges (`decider.ts` imports `typeof declared` from `manifest.ts`
  by design).
- *Scope of unit 1.* Root scripts are `build`, `typecheck`, `lint`, `test`,
  `ci`; `test:pg`, `audit:manifest`, `verify:emulator`, `e2e` and
  `feature-context` arrive with their units, and CI runs the three checks that
  exist. `cloud`, `cli` and `tools/feature-context` are the sketch's files with
  `not implemented` bodies: they typecheck and pass dependency-cruiser, with
  three lint fixes and an ESLint block that turns off `no-unused-vars` and
  `require-await` for them until each lands. `command-center` is a
  `package.json`. The cloud's store contract test is outside the vitest
  include, so it does not run yet.

### Unit 2: cloud store, runtime, HTTP and the `pos` CLI

Unit 2, 2026-10-07. Where the code differs from the sketch, and why.

**The design was wrong in these places:**

- **Node could not run the sources.** The base config said packages run from
  their `.ts` sources under `node --experimental-strip-types`, but every
  relative import named a `.js` file, and type stripping does not rewrite a
  specifier, so `node packages/cli/src/main.ts` failed on its first import.
  Relative imports now name the `.ts` file (`allowImportingTsExtensions`), and
  `pos` and `makan-cloud` run on plain Node 24 with no loader.
- **`IngestBatch.events` had no sequence.** Ingest is defined by the sender's
  sequence (contiguity, gap), but the batch was typed `NewEvent[]`, which has
  none. It is `SequencedEvent[]` (`NewEvent & { sequence }`); the HTTP wire is
  `StoredEventWire` without `recordedTime`.
- **A group cursor of `(recorded_time, sequence)` can skip events.** Events of
  one commit share a recorded time, station and group streams interleave, and
  the server clock can step back. `events` has a `position` identity column
  and the group cursor is a position. Every insert for a group, append and
  ingest alike, happens under that group's `stream_heads` lock, so positions
  commit in order within a group and a cursor never passes a row that commits
  late. `events_group_recorded` became `events_group_position`.
- **Ingest locked only its cursor row.** Station events fold into the same
  group projection rows that group commands write, and they take positions in
  the group's order. Ingest therefore also takes the group's `stream_heads`
  lock (group, then cursor; a command takes only the group), so one writer
  per group holds for projection rows too.
- **The store needed the registry.** `toRow` checks the kind's traits and
  ingest folds into the registry's projections, so `pgStore` takes
  `{ clock, identityKeySecret, registry }`. `toRow` also parses the payload
  with its kind, and `fromRow` parses it back, so a payload reads in its
  schema's key order (jsonb keeps its own).
- **The sandbox refusal cannot live in the adapter.** ADR 0005 says every
  external adapter refuses a sandbox group, but the one-time code seam's
  request carries no group id. `SANDBOX_GROUPS` and `buildCloud`'s
  `sandboxGroups` are dropped until it does; see the open questions.
- **An erased member with a kept identity key is invisible to `load`.**
  `recordByIdentity` can only return `{ id, data }`, and an erased record has
  no data, so the store answers `undefined`. A later sign-up for that phone
  then reaches the member record's identity backstop and rolls back with an
  error instead of refusing `already a member`. Joel's erasure ruling decides
  whether `Loaded` needs an `erased` variant.
- **`envelopeOf` cannot live in the CLI.** The cloud's routes answer with the
  CLI envelope and the CLI depends on the cloud, so `envelopeOf`, `CliEnvelope`
  and the exit and status tables are in `cloud/src/http/envelope.ts`, and the
  CLI re-exports them. `result` is the outcome itself as JSON (`rows` without
  the projection object); `unauthenticated` (no actor from the request, 401,
  exit 4) is the HTTP layer's own outcome. A target answers that wire outcome.

**Changed in the implementation, same design:**

- *Store surface.* `Sql` is the tagged template plus `query`, `exec` and
  `end`; every value crosses as text, a number or null, and JSON as
  `$n::text::jsonb`, because porsager's driver encodes a string bound to a
  jsonb parameter twice. `Store.groups()` lets the dispatcher's poll find
  every group after a restart. `ProjectionRows.list` takes a `filter` (JSON
  containment). `EnvelopeRefused` marks a batch refused for what it says (422
  at the ingest route) apart from a fault. `migrate` keeps a
  `schema_migrations` table under an advisory lock; `schema.sql` is version 1.
- *Append-only in the database.* A trigger refuses UPDATE, DELETE and
  TRUNCATE on `events` for every role, in place of migration 0002's revoked
  grants.
- *Ingest.* The contiguous run after the cursor is inserted; a gap anywhere in
  the batch holds the rest and answers `gap` with the new cursor; a known id at
  its known place is a repeat; a known id elsewhere, a new id at a held
  sequence, or a mixed batch is refused whole.
- *Query rule.* `limit` and `after` page by row key; every other query field
  narrows the rows to that value. One rule for every projection, so no
  feature writes a query handler. No query fields may arrive as nothing or
  `{}`.
- *Dispatcher.* `poll()` (every group with events, then the record sweep) is
  what `start` runs; the cursor advances after each page of 100 events; a
  second command from one reaction derives its id from `eventId#index`; a
  non-accepted process command is reported through `warn` (kinds and ids).
- *HTTP actors.* `Authorization: Bearer` rather than a cookie: no header is
  the customer, the staff dev token (`STAFF_DEV_TOKEN` for one
  `STAFF_DEV_GROUP`) is staff, until staff sign-in (unit 3). The ingest route
  takes an `AuthenticateStation`; the cloud mounts it with `noStationBound`,
  which refuses every upload until device binding (week 2). The command id
  rides in a `command-id` header.
- *Emulator routes.* `POST /__emulator/:seam/arm` and `GET
  /__emulator/:seam/:key`, which answers the last observation as JSON
  (`{ to, channel, idempotencyKey, code }`), not the code as text.
- *Deferred.* `withMemberIdentity` (the masked phone beside a member row)
  arrives with the members screen (unit 3), so `mountQueryRoutes` takes no
  store. The WhatsApp stub file is gone; `ONE_TIME_CODE=whatsapp` is refused
  at start with the reason.
- *SMS adapter.* Generic HTTP: a `SmsGatewayVendor` (request body, answer
  classification) with `genericJsonGateway` as the only one and a
  `TODO(sms vendor)` where the chosen vendor's mapping goes; config from
  `SMS_GATEWAY_URL`, `SMS_GATEWAY_API_KEY`, `SMS_SENDER_ID`, `SMS_TEMPLATE`
  (with `{code}`). Only a sent code is remembered for the 15-minute dedupe; a
  WhatsApp request is `channel not configured`.
- *Emulator state.* The emulator target keeps PGlite and `emulators.json` (each
  adapter's `state()`: armed scenario, codes sent) under `--state`, default
  `.pos/emulator`, so separate `pos` invocations continue one cloud, as the
  design's own terminal session needs; `--state memory` is the design's
  in-memory target, and `pnpm verify:emulator` uses it. The one-time code
  emulator became a script table, and `arm` refuses a name it has no script
  for, which is what audit rule 3 counts.
- *CLI surface.* `pos seam <seam> inbox --key <key>` reads what an emulator
  adapter observed (the design's `Target.observe`); `pos target probe`;
  `--follow` is not built. Tree builders take their parent command; `help.ts`
  and `errors.ts` exist to keep the CLI free of import cycles. `CheckContext`
  gained `eventually` (a process runs after the reply on a cloud target),
  `run` answers the wire outcome and `show` the rows; the checks read the
  settings in force and put back what they change. `DEFAULT_SETTINGS` is
  restated in the checks because the CLI may not import a feature's insides.
- *Schema walker.* `contracts/src/schema-shape.ts` reads fields, optionality,
  enum values and personal paths off a zod schema once, for the CLI's flags,
  the HTTP query string and audit rule 5.
- *Audit inputs.* `tools/boundaries/avoided-terms.json` is generated from
  fnb-pos `CONTEXT.md`. Rule 4 reads the check files for literal names in
  `t.run`, `t.show`, `t.drill` and `toBeRefused`, and `toBeRefused` checks the
  answering command's `refuses` at run time.
- *Tests on Postgres.* `pnpm test` runs the store contract on PGlite only;
  `pnpm test:pg` (`TEST_PG=1`) runs it on `DATABASE_URL` only. The sketch ran
  both whenever `DATABASE_URL` was set, which would have run Postgres twice in
  CI and, because the suite drops the `public` schema, wiped a developer's
  database on a plain `pnpm test`.
- *Boundaries.* dependency-cruiser lets the store contract test import
  `identity-key.ts`, to check the key the store indexes. The ESLint
  relaxation now covers `tools/feature-context` only.

### Unit 3: command center, staff sign-in, public limits, Playwright, feature-context

Unit 3, 2026-10-07. Where the code differs from the sketch, and why.

**The design was wrong or silent in these places:**

- **The members screen needed counts by date.** Ruling 7 asks for members
  by day and by source; `member-count` had only `bySource`, and the sketch's
  page "never computes a count itself". The row gained `byDate`
  (`YYYY-MM-DD` -> members), the Malaysian calendar date of `member joined`,
  through a new pure `calendarDateAt(instant, offsetMinutes)` in
  `contracts/src/instant.ts`. The offset is a constant (+08:00, no daylight
  saving) in `projections.ts` until group settings carry a time zone. A
  database holding `member-count` rows from before this change needs that
  projection rebuilt; none exists outside development.
- **`sign-ups` could not be paged.** The funnel reads every challenge, and the
  query had no `after`, so it stopped at 500. It has `after` now (challenge
  ids are UUIDv7). The help snapshot changed with it.
- **The customer cannot read the notice version in force.** A customer reads
  no projection, so the page cannot ask `crm-settings`. The notice version,
  `maxAttempts` (for "N tries left") and the resend wait are build-time
  values in `command-center/src/config.ts`, matched to the defaults; a stale
  page learns it from the `notice outdated` refusal and offers a reload.
- **`withMemberIdentity` needed a rule, not a feature name.** The query route
  adds `identity: { phone, name }` to every row that carries a `memberId`,
  for a `staff` actor only, read from the feature's record named `member`.
  The phone goes through `maskPhone` (`+6012****789`; an 011 number has one
  star more), so the full phone never reaches the browser; the name is shown
  to staff as it is. One record read per row (pages of 50 on the screen, 500
  at most). The CLI's emulator target calls the runtime directly and still
  prints rows as they are, with phones masked by its own output.
- **A rate limit has its own wire outcome.** `rate limited { retryAfterSeconds }`
  joins `WireOutcome` beside `unauthenticated`: HTTP 429 with `Retry-After`,
  exit 3 (try later) in the CLI.

**Changed in the implementation, same design:**

- *Staff sign-in (stopgap until `staff-and-permissions`, marked so in
  `auth/staff-accounts.ts`, `http/auth.ts`, the migration and the CLI).*
  Email and password accounts of one group each in a system-scope
  `staff_accounts` table (migration 0002, applied by the store's migrator), not
  a feature record: credentials are not business facts, and the table is
  dropped when staff-and-permissions lands. Passwords are scrypt from
  `node:crypto` (N=2^17, r=8, p=1, 16-byte salt, stored as
  `scrypt$N$r$p$salt$hash`) rather than argon2id, so no native dependency;
  an unknown email still costs one scrypt, so timing does not tell which
  emails exist, and both misses answer the same 401. Sessions are 32 random
  bytes in an httpOnly, SameSite=Strict, Secure (`COOKIE_SECURE=false` only for
  local http on a LAN address), Path=/ cookie for 12 hours; the database keeps
  the SHA-256. SameSite=Strict alone is no CSRF defence across sibling
  subdomains (one site); `packages/cloud/src/http/cross-site.ts` owns the
  guard. `authenticate` reads the bearer token first (the dev token,
  kept for the CLI), then the cookie. A cookie that is expired, unknown or of
  another group is no session at all, not a refusal, so a phone that once
  signed in as staff can still sign up as a customer; a staff read then
  answers 403 and the screen goes to sign-in. Sign-in is rate limited per IP.
- *Adding an account.* `pos staff add --email <e>` (password from
  `POS_STAFF_PASSWORD` or `--password-stdin`, never a flag) adds it on the
  emulator target directly and on `--cloud` through
  `POST /api/g/:groupId/staff-accounts`, which a staff actor of that group may
  call (in practice the dev token in `POS_SESSION`). A signed-in browser could
  call it too; staff-and-permissions owns who may.
- *Per-IP limits.* In memory, a fixed window per (route, address), for one
  cloud instance; a second instance needs the counters in Postgres or at the
  load balancer. Defaults: `start-sign-up` 30 and `join` 60 per 10 minutes,
  sign-in 10 per 15 minutes, generous because venue Wi-Fi and carrier NAT put
  many people behind one address. Behind proxies, `TRUST_PROXY_HOPS` picks the
  address the nearest trusted proxy saw; without it `X-Forwarded-For` is
  ignored, so a client cannot choose its own key. Middleware mounted before the
  command routes in `buildCloud`, not in the runtime.
- *The cloud serves the command center.* `STATIC_DIR` (default
  `packages/command-center/dist` when built): hashed assets cached a year, any
  other app path answers `index.html`, `/api/*` and `/__emulator/*` never fall
  back. One origin, so no CORS and the cookie stays Strict. Every response
  carries Hono's secure headers; API bodies are capped at 64 KiB.
- *The app.* React 19 and Vite 7, TypeScript strict with `Bundler` resolution
  (tsc emits declarations to `.tsbuild/`, Vite builds `dist/`). Four routes
  need no router library (`router.ts`). The public link is
  `/join/:groupId?s=<source>` (the task's `s`, shorter in a QR, not the
  sketch's `src`); a missing or malformed tag is `direct`. The phone step
  accepts 01x mobiles only (the code goes by SMS) in any common spelling and
  sends E.164; the cloud parses again. Each tap mints a UUIDv7 command id and
  keeps it until an answer arrives, so a retry after a dropped connection
  cannot act twice. The `join` refusal switch is typed from
  `typeof crm` (`import type` from `@makan/domain`), so a new refusal is a
  compile error. Strings are one typed object per locale (`strings.ts`); EN
  only, ZH and BM are another object each. The PDPA notice is a placeholder
  shown with a "Draft from NGJ, not final" badge and its version. The brand is
  an "NGJ" wordmark until NGJ supplies its logo and colours. `api.ts` answers
  the wire outcome, not rows, so the page can tell signed-out from failed.
  Not built from the sketch: the members screen's "withdraw consent" row
  action, and ZH.
- *Playwright.* No global setup: the `webServer` runs `e2e/server.ts`, which
  is `buildCloud` on PGlite in memory with the emulator adapter, the built
  app, and one seeded staff account. Two projects, a 360 px touch phone and a
  1280 px desktop, run the sign-up with the voucher, the existing member,
  wrong codes through to a new code, staff sign-in with the masked phone
  (checking the page and every API answer for the full number), the wrong
  password and sign-out. The code is read from the emulator route, as the
  sketch said. `pnpm e2e` builds the app first; CI installs Chromium.
- *feature-context v0.* The snapshot of each feature is
  `packages/domain/src/features/<name>/CONTEXT.snapshot.txt`, checked by a
  vitest test and by `pnpm feature-context --all --check` in CI;
  `crm.example.txt` is gone, the snapshot replaces it. ts-morph reads syntax
  only (no type checker): a field's type is the name its schema has in the
  folder (`RecordId`, `DayMonth`, `RecordId | null`, `Instant[]`), else its
  zod shape; so `start-sign-up`'s phone prints as `PhoneInput`, not the
  sketch's `Phone`. The process fallback is not printed, and check names are
  printed whole. The ESLint relaxation for the stub is removed.
- *The design-process skill's variants step was not run.* As a delegated
  build with no designer in the loop, the screens went straight to one
  version, reviewed in screenshots at 360 px and on desktop with seeded data.

### Unit 3 follow-up: the code is 123456, MAKAN_ENV, `pnpm dev`

2026-10-07, at Joel's request: the one-time code in a test environment is
always 123456, and there is one obvious way to log in locally.

- **The emulator sends 123456 on every delivered send** (`EMULATOR_CODE` in
  `emulators/src/one-time-code.ts`), not the sketch's counter (`100000`,
  `100001`, ...). The terminal session near the top of this file still shows
  the counter; the code is right.
  Idempotency keys, the failure scenarios, `delayed`, `state()` and `reset`
  are unchanged. `oneTimeCodeEmulator` now takes one options object:
  `restored` (was the positional argument) and `code(sentBefore)`, for a test
  that needs distinct codes. Tests that prove "the right code joins and a
  wrong one is rejected" use 123456 and 654321. A second send can no longer be
  told from the first by its code, so the CLI check and the Playwright
  journeys wait for a send with a new `idempotencyKey` (the event id of its
  `sign-up code requested`). Re-requesting still re-arms the challenge; with
  the emulator the new code equals the old one, so "the old one no longer
  works" is only observable with a real adapter or a custom `code`.
- **`MAKAN_ENV` is required** (`local | test | staging | production`) by
  `fromProcessEnv`. Staging and production refuse `ONE_TIME_CODE=emulator`,
  set or defaulted, at startup (exit 2, the reason on stderr); `buildCloud`
  refuses it too, so no caller can mount the `/__emulator` routes there.
  `buildCloud` called directly (the e2e server, the CLI's emulator target, the
  tests) counts as `test` unless `environment` says otherwise.
- **`pnpm dev`** builds the command center and runs
  `command-center/e2e/dev.ts`: `fromProcessEnv` with MAKAN_ENV=local, the
  emulator, PGlite in `.data/dev` (members and the staff account survive a
  restart), `COOKIE_SECURE=false` (Safari keeps the cookie on
  http://localhost), the Playwright demo group, and a seeded staff account
  `ops@ngj.local` / `makan-demo`, added again on every start and answered
  `email taken` after the first. Without `PORT` it takes the first free port
  from 4173 (the e2e server may hold 4173) and the banner prints the one in
  use. It lives beside `e2e/server.ts` because it shares the fixture's group;
  the Playwright account (`ops@ngj.example`) is unchanged.
- **The password floor is 8 on MAKAN_ENV=local only.** `makan-demo` is 10
  characters and the staff account rule is 12, so `staffAccounts` takes a
  `minPasswordLength`, and `buildCloud` lowers it for `local`. Test, staging
  and production keep 12.
- *Small moves.* `serveCloud` (listen, run the dispatcher, stop on SIGINT or
  SIGTERM, answer the port) is shared by `makan-cloud`, the e2e server and
  `pnpm dev`; the start line names MAKAN_ENV. `@hono/node-server` left the
  command center's dependencies.

## Open questions and risks

- **Erasure and the voucher.** Should a member erasure keep the HMAC identity
  key, so the same phone can never claim a second opening voucher? The sketch
  says yes (`keepIdentityKeyOnErasure: true`); PDPA counsel decides.
- **Value-level leak.** Closed 2026-10-10: `Personal<T>` is opaque, so a
  decider can no longer copy a phone into a plain string field of an event;
  `reveal()` (`@makan/contracts/reveal`) is the exit, for adapters, emulators,
  the cloud store and tests only. Claim T01 in
  `packages/contracts/src/tests/personal.type-test.ts` (was `known-gap.ts`).
- **Compile errors for agents.** An undeclared emission is reported on the
  handler's `decide` with a long type; the readable line is at the bottom
  (`'"voucher issued"' is not assignable to '"consent withdrawn"'`). If agents
  stumble, fall back to the runtime emitted-kinds test (graft 3).
- ADR 0005 A.3 lists the business day on every event. CRM's kinds are
  group-scoped; the sketch puts `businessDay` on outlet-scoped kinds only. Is
  that the intended reading?
- "channel" is an avoided term in `CONTEXT.md`, but the CRM ruling says
  "marketing channels". Preferred: add a "marketing channel" entry to
  `CONTEXT.md` rather than a scoped exception in the manifest audit.
- Which local SMS gateway for the 19 October staging run? The adapter is
  generic HTTP; the vendor decides the template format and whether
  `idempotencyKey` is honoured.
- Staff sign-in (unit 3) is the stopgap: email and password in
  `staff_accounts` until `staff-and-permissions`. Who may add accounts, and
  whether sessions should be revocable per person from the command center,
  is that feature's to decide.
- Before the 19 October demo: NGJ's PDPA wording and its notice version, the
  voucher copy and expiry, and NGJ's logo and colours. Each is a placeholder
  marked in the page or its config.
- The per-IP limits and the session store are in one process's memory and
  Postgres respectively; the limits need a shared counter before a second
  cloud instance.
- PGlite maturity: the store contract on both drivers is the test; if PGlite
  fails where Postgres does not, the fallback is Postgres in every job, not a
  second store.
- The `Store` interface and its transaction handle are wide (eight and seven members); if `sync` (week 2) wants more, split
  the record store from the event store behind the runtime.
- **Sandbox groups** (unit 2). The one-time code request has no group id, so
  no adapter can refuse a sandbox group. Options: put the group id on the seam
  request and add a `sandbox group` delivery failure, or have the composition
  root hand sandbox groups the emulator adapter (which also lets the staging
  smoke read codes). Needed before `pos crm verify --cloud staging --group
  ci-sandbox`.
- **Station ids across groups** (unit 2). The stream id of a station is its
  station id (ADR 0012 D1), and `ingest_cursors` and the unique
  `(stream_id, sequence)` are keyed by it alone, so two groups that both bind
  a `u1` would share a stream. Either station ids are unique across groups
  (assigned at binding), or the cloud keys station streams by group too.

## Next implementation step

Built in units 1-3; the reconciliation above records where the code differs.
