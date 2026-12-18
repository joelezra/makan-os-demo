# Verify: landlord-endpoint (seam)

## Role
The mall operator's system (TRX, Tangent SalesHourly 2.6), which must receive
the exact bytes the landlord feed rendered, under the right machine id's
login, and whose answer must come back in its own words.

## Working means
- The adapter sends the body unchanged, under the login of the machine id it
  carries, and returns `accepted` with the landlord's counts, `rejected` with
  its code and message, or `not transmitted` with why (unreachable, timed
  out, login refused, not configured, sandbox).
- A repeat with the same transmission id changes nothing the landlord holds
  (`double-accepted` leaves one figure per business day).
- Credentials are the adapter's settings only: never in an event, a record
  or a log line.

## Steps
1. `pnpm vitest run seams/landlord-endpoint`: the contract
   (`port/tests/contract.ts`) on the emulator and the Tangent adapter.
2. Each scenario: `pnpm pos seam landlord-endpoint arm <scenario>` for
   `accepted`, `rejected`, `timed-out`, `unreachable`, `login-refused`,
   `double-accepted` and `not-configured`, then let the landlord feed's daily
   send run (once it exists) and read its status.
3. Against TRX staging, by hand, with the staging login from the secret
   store: one sample body, its answer kept with the log.

## Record
The commit sha, the transmission (machine id, content type, body hash, id),
the scenario armed and the answer. Never a credential. Recordings go in
`seams/landlord-endpoint/fixtures/<case>/` (`.claude/skills/record-replay`).
