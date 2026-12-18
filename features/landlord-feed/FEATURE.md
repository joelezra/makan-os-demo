# landlord-feed

The landlord sales feed: a mall operator (a **landlord**, TRX first) receives each outlet's gross turnover by hour, the
way its lease asks, with zero staff effort, and finance can prove every figure the landlord holds came from our own
log. Design: fnb-pos `docs/spec/mvp.md` "The landlord sales feed"; the TRX design of 2026-12-03 (names approved by Joel
2026-12-04).

## Shape

- The feature renders, the seam transmits. The figures, the gross turnover selection, the tender split and the bytes
  belong here (pure, in `domain/`); the session and the wire belong to the seam `landlord-endpoint`, whose adapters only
  log in, post the exact bytes and read the landlord's answer.
- `landlord set` (group): one per mall operator and protocol, shared by every outlet in that mall: the tender code of
  every **tender scheme** (card scheme, named wallet, any other wallet, cashback), the gross turnover selection (a rung,
  plus whether service charge and rounding count and refunds come off), the send time, the deadline (hours after the
  business day ends, 24 by default), the window and the correction days. A scheme with no code is refused by name at onboarding, never on a trading day.
- `landlord sales feed set` / `ended` (outlet): the landlord, the machine id (or one per station, one of them designated
  the default for sales with no station or a station given none, so the ids always sum to the outlet's day), the first
  business day (day 1 of the batch number), the last day with a reason. A machine id is one outlet's per landlord, in the
  landlord's form (Tangent: 8 digits).
- `landlord-days`: each outlet's business day by station and clock hour (event time in the outlet's zone), folded from
  `bill issued` and the `payment confirmed` that names its scheme. Each bill's figures are split across its tenders pro
  rata by largest remainder, so a landlord's tender columns sum to its gross turnover in every hour by construction. A
  bill of RM 0.00 is no receipt. Pax is 1 per bill at an unattended station, 0 (not captured) elsewhere. Live sales only: a test outlet never reaches a landlord.
- `formats/tangent-saleshourly-2.6.ts`: figures in, exact bytes out (compact, 24 rows per day, strings, 2 decimals,
  `YYYYMMDD`). Its golden is the body TRX staging accepted on 2026-12-03, byte for byte, both from figures and from
  fabricated bills. The checks Tangent does not make (gross turnover >= 0, columns sum to the hour, hours sum to the
  day, the format, 128 KB) hold a day back as a **blocked submission** with its gap; it is never sent.
- `due.ts`: when a day is first due (the first send time at or after it ends), its deadline (counted from its end), the window each send carries, the correction days,
  the revision rule (rises only when the figures or the provisional mark change) and the retry ladder (5, 15, 30, 60
  minutes, then hourly, until the deadline).

## Not yet

- The daily schedule and decider (`send landlord submissions`), the process that transmits, `record landlord answer`,
  `resend landlord submissions`, `landlord transmission sent` / `answered`, `landlord submission blocked`, the status
  and the statement come with the next unit; `due.ts` and `submission.ts` are what they will call.
- `show landlord-sample` needs a read that joins three projections (the landlord, the feed, the day): the kit has no
  read-time view yet. `landlordSample` (domain) renders it and its golden test proves the bytes.
- Recipes prove `landlord-feed.set-up` now. The daily post, revisions and the sample need kiosk bills in the cloud's log, which
  the kiosk upload stack brings; until then the fold, split, selection and format are proven on fabricated bills.
- Voids and refunds net to the original bill's day and hour once `bill voided` and `refund issued` exist.
