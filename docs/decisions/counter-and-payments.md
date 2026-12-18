# Counter and Payments: decisions

One line per decision: the date, what was decided, why, and who decided
(VISION.md rule 11). The pillar owns bill-and-receipt, menu-catalogue,
money-engine, token-pool, the `unattended` and future cashier station kinds,
and the seams card-terminal, printer, scale, scanner and qr-payment.

| Date | What | Why | Who |
|---|---|---|---|
| 2026-12-16 | bill-and-receipt's recipe goes in `docs/verify/bill-and-receipt.md`, its recorded runs in `docs/verify/fixtures/bill-and-receipt/`, until F01 lets a feature folder hold `VERIFY.md` and `checks/fixtures/`; then both move unchanged | F01 refuses both beside the code today; Finance and Close chose the same place (PR 712) | Counter and Payments thread, while Joel was away; Joel to confirm |
| 2026-12-16 | Until the recorder exists, a recorded run is the recipe's lines with their `--at` instants (`inputs.jsonl`), its assertions (`expected.json`), `meta.json`, and the verify log it passed in, first line the sha | The record-replay skill's interim rule; the recipe runner takes no seed, so ids are matched by capture order | Counter and Payments thread |
| 2026-12-17 | Receipts print by themselves by default; an outlet can be set in the command centre to ask the diner "Print receipt?" (PR 683) | The receipt is the default proof of sale; asking is the outlet's choice (J02) | Joel |
| 2026-12-17 | Names approved: `when the diner asks`, `ask for a receipt`, `receipt asked`, `set receipt answer time`, `receipt answer time set`, `receipt-answer-times` (PR 683) | Names review | Joel |
| 2026-12-17 | `bill issued` (version 2) and `payment attempted` (version 3) carry a typed `diner`: `walk-in`, or `member` with `memberId`; never an empty member field. Online bills carry the same field (issue 699) | Guests and Marketing join what each member eats through the bill; a state in a nullable field is easy to misread (issue 701) | Joel |
| 2026-12-17 | The ten `station-order.*` journeys are renamed `bill-and-receipt.*` in fnb-pos (fnb-pos PR 162) | `features check` credits a recipe only to a journey whose id names its feature; no `station-order` feature exists | Joel |

## Figures

Baseline at 5f38ec8 (integration, 2026-12-16):

- Approved journeys proven: 33 of 59 (26 with no recipe; 10 of those are
  `station-order.*`, which no feature can prove by its id today).
- `pnpm pos bill-and-receipt verify --emulator`: 13 checks and 42 recipes
  passed, none pending.
- Settlement difference per day, time from start screen to paid, failed and
  abandoned card attempts and refunds per 100 bills: not measured yet; no
  trading day has run.
