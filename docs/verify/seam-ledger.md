# Verify: ledger (seam)

## Role
Finance, or the owner until a finance role exists, who needs each posting
makan-os makes (WMS's month-end pack today, the daily sales posting next) to
land in AutoCount once, balanced, or as an import file they can load by hand.

## Working means
- A posting that does not balance, has a line in part-sen or one with both a
  debit and a credit, or a purchase invoice with no creditor, is refused
  before anything leaves (`postingFault`).
- The import file follows AutoCount's import columns (`IMPORT_COLUMNS`) and
  its totals equal the posting's.
- A repeat with the same idempotency key posts nothing more and answers as
  the first did.
- A test book never receives a live posting, and the other way round.

## Steps
1. `pnpm vitest run seams/ledger`: the port's contract
   (`port/tests/contract.ts`) run by the emulator and each adapter.
2. Each scenario on the emulator: `pnpm pos seam ledger arm <scenario>` for
   `file-made`, `posted`, `refused`, `down`, `not-configured`, then drive the
   caller (today WMS's month-end pack, `pnpm pos wms verify --emulator`) and
   check the delivery it records.
3. By hand, once before go-live: import a file made by the `import-file`
   adapter into NGJ's AutoCount test book (journey `accounts.import-file`).

## Record
The commit sha, the batch sent (postings and lines, no personal data), the
scenario armed, and the delivery answered. Recordings go in
`seams/ledger/fixtures/<case>/` (`.claude/skills/record-replay`).
