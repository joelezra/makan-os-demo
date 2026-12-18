# money-engine

The money rules of a bill, in one place: what a line costs, what a discount is
worth, the service charge, service tax, bill rounding, cashback and refunds, all
in integer sen. Every station and the cloud import the same functions from
`domain/values.ts`, so a kiosk page, the bill a station issues and a refund in the
command center agree to the sen.

It is a library (`library: true` in its manifest): no commands, events or records.
The features that issue bills call it by value; it decides arithmetic only, never
who may apply a voucher or whether its terms are met.

The rules and their test cases are fnb-pos `docs/spec/money-engine.md`, built on
ADR 0002 (accepted 2026-09-12). High-risk lane: Joel reviews every diff.

Words: **menu amount** (what a line costs before discounts), **weighed amount**
(grams x tariff, kept beside a minimum charge that replaced it), **tariff** (sen per
100 g, the only unit), **minimum charge**.

Built: all six slices of the spec. Slice 1 line amount and subtotal; 2 tax per class
at bill level allocated to lines, and bill rounding; 3 line and bill discounts
(vouchers before tax; a free item is one unit of its line); 4 service charge (outside the tax base by default) and
inclusive display; 5 cashback as a tender after rounding; 6 refunds replaying stored
figures, unit by unit for count lines, whole for weighed lines, rounding on the
refund that completes the bill, never more than is left of what the bill collected
(a rule 13 refinement for negative rounding, ruled by Joel 2026-11-06), split pro rata
over card and cashback on the running refunded total.
