# Decisions: Stock and Purchasing

One line each: date, what, why, who decided.

- 2026-12-16: Cross-group supplier isolation is proven by a cloud test (`features/procurement/cloud/tests/across-groups.test.ts`), not a recipe, until the emulator can hold a second group. Why: milestone 1 asks for proof that a supplier never sees another group's orders, and a recipe runs in the emulator's one group. Decided by the Stock and Purchasing project, pending Joel.
- 2026-12-16: The daily stock summary (`daily-stock-summaries`, PR 730) comes before the counter gap, food cost and gap alert, and counts a correction on the day of what it corrects. Why: each of those adds up days between two counts, and a projection keyed by stock location cannot read the group's stock categories. Decided by the Stock and Purchasing project; Joel approved the name on 2026-12-17.
- 2026-12-17: The supplier invoice shape (PR 734) names the invoice number brand `SupplierInvoiceNumber`, and its refusals `supplier invoice number taken` and `supplier invoice already signed off or disputed` (were `InvoiceNumber`, `invoice number taken` and `supplier invoice settled`). Why: each name says whose number and which states it means, as the names review picked. Decided by Joel, 2026-12-17.
