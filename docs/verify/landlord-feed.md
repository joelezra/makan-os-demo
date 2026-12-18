# Verify: landlord-feed

## Role
The owner, who sets up the mall (TRX) once as a landlord with its tender
codes and gross turnover selection, and gives the outlet the machine id the
mall issued. Afterwards the mall operator's system is the receiving role: it
must get each business day's gross turnover by hour, once a day, with no
staff effort.

## Working means
- A landlord is set only when every tender scheme has a tender code; a
  missing one is refused with the scheme named.
- A machine id belongs to one outlet per landlord, in the landlord's form
  (Tangent: 8 digits).
- Each outlet's business day by hour has each tender scheme's share summing
  to its bills, and the rendered Tangent SalesHourly body matches the body
  TRX staging accepted on 2026-12-03, byte for byte.
- A test outlet never reaches a landlord.
- Not built yet (journeys proposed, not proven): the daily send, the
  landlord's answer, the retry ladder, blocked submissions, the status and
  the statement.

## Steps
1. Front door: `pnpm dev`, sign in as the owner (banner lines). There is no
   landlord page yet; drive it from the terminal.
2. `pnpm pos landlord-feed verify --emulator`: the checks and the recipe "the
   owner sets TRX up as a landlord and gives the outlet its machine id"
   (`landlord-feed.set-up`), with `trx.json`, `trx-without-mydebit.json` and
   `trx-machine.json` from `MAP.gen.md` beside you.
3. The bytes: `pnpm vitest run features/landlord-feed/domain/tests` (the
   golden Tangent body, the split, the due times and the retry ladder).
4. The wire, on the seam emulator: arm each of `accepted`, `rejected`,
   `timed-out`, `unreachable`, `login-refused`, `double-accepted` and
   `not-configured` with `pnpm pos seam landlord-endpoint arm <scenario>`
   once the daily send exists; until then the seam's own tests:
   `pnpm vitest run seams/landlord-endpoint`.

## Record
The commit sha, the recipe lines with their `--at` instants, the JSON files
fed to `--from`, and for a send the scenario armed and the exact bytes
transmitted (their hash is on the event). Recordings go in
`features/landlord-feed/checks/fixtures/<recipe>/`
(`.claude/skills/record-replay`). Never a real login or machine credential.

Last run: `pnpm pos landlord-feed verify --emulator` at 5f38ec8, 2026-12-16:
5 checks and 1 recipe passed.
