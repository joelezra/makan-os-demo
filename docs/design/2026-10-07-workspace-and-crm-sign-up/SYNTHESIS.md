# Synthesis decision

**Base: candidate 2.** The cross-judge (Fable) recommended it. My own scores agree on the deciding criterion, interface depth: one `GroupRuntime.execute/query`, HTTP routes and CLI derived from the registry, and no per-feature shell code. Feature two adds a folder and a registry line and nothing in `cloud`. That is the property every later feature leans on. Candidate 1 needed a per-feature binding file, bespoke public routes beside the generic ones, and wire types restated in `contracts/http.ts`. It also wrote its challenge row (with the plaintext phone) in `load`, before the decision, which contradicts its own rule that "records is the only exit".

**Scores (mine / judge's, C1 then C2):** log 4/4 vs 4/4; narrowing 5/5 vs 4/4; CRM invariants 4/4 vs 2/3; depth 3/3 vs 4/4; verification 5/5 vs 5/5; shippable 3/3 vs 4/4. My CRM score for C2 is lower than the judge's for the two spec breaches below.

**Convergence (shipped as consensus, no graft needed):**
- The envelope type is derived from per-kind traits; business day appears on outlet-scoped kinds only.
- Decision = accept(events, records) | refuse, the single exit for personal data, with `Personal` brands refused in event and projection types.
- Generic JSONB projection rows double as decider state.
- A per-group `stream_heads` row lock gives one writer per stream, and command ids make commands idempotent.
- zod schemas live in the feature folder.
- PGlite backs the emulator; server Postgres backs staging.
- Neither candidate puts a phone pseudonym in events.

## Grafts

1. **The code and the phone stay out of the log** (from C1, reworked into C2's record model). Phone verification becomes a `phone challenge` record (personal: phone, phone key, code hash, attempts, expiry, consumed), created by the `start sign-up` decision as a record write. Events carry only `challengeId`:
   - The process hands the code hash back in a command, and the decision stores it in the record, so the event never holds it.
   - `join { challengeId, code, name?, birthday?, consent }` has **no phone field**. The phone comes from the challenge, so a verified phone holds by construction.
   - A wrong code is an accepted decision (`sign-up code rejected`, attempts + 1 on the record), not a refusal, so attempts persist.
   - The member record is written only at `join`.
   - C2's member-record-before-verification and its `purgeUnreferenced` cleanup are dropped. C2's `request`/`command` split and the `resolve` hook on the manifest are dropped with them, because `start sign-up` mints the challenge id from the command id.
2. **No membership enumeration from the public page** (the judge's catch against C2). `start sign-up` answers the same way whether or not the phone is a member, and the code is always sent. Only after a correct code does `join` reveal "already a member", by then to the phone's owner. Cost: one SMS per repeat sign-up.
3. **Typed emits and refusals per command** (from C1). The manifest declares `emits` and `refuses` per command, and the decider's return type is limited to them. Refusals form one closed list for the page, the CLI exit codes and the checks. Fallback if the compile errors are unreadable for agents: the proposal's runtime emitted-kinds test. Decided in the first two days.
4. **Structural index-only imports** via package `exports`. ESLint bans impure globals in `domain` with messages, so eslint-plugin-boundaries is dropped as a duplicate of dependency-cruiser. Postgres runs in CI on every commit, not nightly, plus the `pos crm verify --cloud staging --group ci-sandbox` smoke after deploy (all from C1).
5. **HMAC phone key** (from C1). The identity index is unique on `(group, phone_key)`, where the key is an HMAC with a secret only `cloud` holds. A PDPA erasure can delete the phone and keep the key, so one voucher per phone survives erasure if Joel allows it (open question).

## Kept from C2 against C1

- **The per-process cursor dispatcher, not pg-boss, in week 1.** C1's head-of-line objection is answered by the process never blocking: every adapter call has a timeout, and a failure becomes a `sign-up code not delivered` command and advances the cursor. pg-boss arrives with the first long-running job (settlement fetch, exports), as ADR 0011 names it.
- **`StreamId = GroupId | StationId` literally** (ADR 0012 D1). C1 used a prefixed string.
- **Settings as events** (`crm settings changed`), because consent cites a notice version and the history of versions must be in the log.

## Rejected

- C1's per-feature cloud bindings and bespoke routes (depth).
- C2's code hash in the log (secret reversible from log read access).
- C2's `already a member` answer on `start sign-up` (enumeration).

## Also noted

- "channel" is an avoided term in `CONTEXT.md`, but the CRM ruling says "marketing channels". The manifest audit needs a scoped exception, or CONTEXT.md needs a "marketing channel" entry. The second is preferred.

## Dropouts

None.
