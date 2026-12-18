# token-pool

Each outlet's token pool: the buzzers and clips its kiosks accept (CONTEXT.md,
token pool and order identity token). The spec is fnb-pos
`docs/spec/token-pool-page.md` round 3 (Joel 2026-11-29); the QR codes
printed on the stickers are fnb-pos `docs/spec/station-scan-codes.md`
(`KM-BZ-<code>`, `KM-CL-<code>`).

Who uses it: an outlet's manager or the owner, from the command center's
Kiosk page "Buzzers and clips". Cashiers never manage the pool.

- **Make.** A manager asks for how many (1 to 200) of a kind; each new token
  takes the lowest free number of that kind at that outlet, the gaps a
  delete left first, and nothing passes 999. Each gets a fresh code for its
  QR, made by the decider from the command id, so a retried command makes
  the same codes and a new one new codes.
- **Delete.** A lost, broken or test buzzer or clip is deleted by its number:
  it leaves the pool and its number is free. The token made next under that
  number has a new code, so the old sticker stays refused.
- **Stickers.** A manager prints the stickers of the live tokens of a kind,
  all of them or runs of numbers, as an A4 sheet at the side picked or as
  PNG files. Each print is the command `print stickers`, recorded as the
  event `stickers printed` with the runs asked and the tokens drawn by
  number and code, so a deleted token is never printed and what was skipped
  is the numbers asked less those drawn; a print that names no live token
  is refused `nothing to print`. The event records that the stickers were
  drawn for printing, not that paper came out: PNG files print nothing by
  themselves. The projection `sticker-prints` keeps one row per print: the
  runs asked, the tokens drawn, the side, the output, who printed and when.
  The page issues `print stickers` before it draws, and draws exactly the
  tokens the event names.
- **The kiosk.** The made and deleted events go down to the outlet's kiosks
  by station sync; a print stays in the cloud.
  A scanned code is accepted only when it is a live token of its kind at the
  kiosk's outlet, and the kiosk shows that token's number.

Decisions: the pool's events are outlet-scoped (`OUTLET_KIND`), like an outlet's
other settings (`minimum weight set`), so station sync's "this outlet's only"
filter carries the made and deleted ones down. The `token-pool` projection keeps one row per outlet and kind
with its live tokens, at most 999, so the kiosk checks a scan offline.

## Names (sent to the naming owner, Dec 12)

Checked against fnb-pos `CONTEXT.md` at 27904cf, which has no "sticker"
entry. The spec `token-pool-page.md` says "sticker" throughout; "label" is
rejected because the spec calls the number beside the QR the label.

- Command `print stickers`: the manager's act, in the spec's words.
- Event `stickers printed`: the past tense of the command.
- Refusal `nothing to print`: the runs asked for hold no live token.
- Projection `sticker-prints`: the log of prints, one row each.
- Field `numbers` (the command) and `asked` (the event): runs like `1-20`,
  never "range", since `CONTEXT.md` avoids "number range".
- Field `sideMm`: the side of a square sticker in millimetres; the command
  takes one of the sizes offered, the event any whole number up to 210.
- Field `output`: `sheet` (an A4 sheet) or `png` (PNG files); the list only
  grows.

The logic PR follows only after Joel approves these names; fnb-pos
`docs/spec/token-pool-page.md` T3 ("records nothing") is updated then.
