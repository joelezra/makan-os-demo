# The paid bill: `bill issued`

Design note, 2026-10-19. Approved by Joel on 2026-10-19, the order number and
the points edge cases on 2026-10-20 (rulings in section 8). High-risk lane: money math, tax
and rounding, offline sync, audit trail. Nothing here is built. Every money
decision is marked **[money]**.

Sources: fnb-pos `CONTEXT.md`, `docs/spec/mvp.md` and `cashier.md` as on branch
`fm/crm-campaign-journeys` (the newest; fnb-pos `main` lacks the member and
voucher terms), ADRs 0001, 0002, 0004, 0005, 0006, 0010, 0012,
`docs/reference/receipts/findings.md`, makan-os-design `directions/MIX.md`,
makan-os main `eb1b564` (`features/crm/MAP.gen.md`, `packages/contracts`),
and the blueprint rulings R-003, R-004, R-006.

## 1. The problem

1. A paid bill is the most-read fact in the system: receipt, CRM, KDS,
   AutoCount, e-invoice, landlord feed, per-day summary, later agents.
2. Today the spec scatters it: `payment confirmed` carries the tender, lines sit
   in cashier events, and nothing names the bill as one record.
3. Each view must recompute to the sen from what the bill stored, never from
   today's settings (ADR 0002 rules 9 and 10).
4. The bill must hold no personal data, yet the receipt prints a member block.
5. The bill comes into being at the station, offline if need be (ADR 0006),
   while vouchers and points live in the cloud (CRM).

## 2. The event

**Name: `bill issued`.** CONTEXT.md has no "bill closed": a bill "comes into
being" when the tender confirms, and that moment allocates the receipt number.
At an unattended station nothing was open, so "closed" names a state that never
existed, and "closed" already belongs to shift and business day. `bill issued`
uses no avoided term (F07).

**Who and when.** The order authority station (ADR 0006), in the same atomic
append as `payment confirmed` (ADR 0012 D2), from one command. At an
unattended station the actor is `device`; at a cashier station it is the
signed-in `staff`. A recorded tender (cashier, off at the pilot) emits
`payment recorded` + `bill issued` the same way.

**Why a kind of its own, not a fatter `payment confirmed`.** Tender attempts
and bills are different things. One order can see two confirmations (payment
rule 8: a double confirm is voided, and it is still one bill). A bill can come
from a recorded tender. Mixed tender may come later. Keeping the bill in one
kind lets every reader read one kind. `payment confirmed` keeps every rail fact
of payment rule 10, verbatim; the bill references it.

Envelope (contracts, unchanged): event id, stream, sequence, command id, group,
outlet, station, business day with timezone and reporting hour, actor, event
time, recorded time, tax identity snapshot, money-rules version. Traits:
`{ scope: 'outlet', stationRaised: true, salePath: true, money: true }`.

```ts
// kind 'bill issued', v1. All money is integer minor units (sen) of `currency`.
type BillIssued = {
  billId: RecordId;               // one bill per order, derived from orderId
  orderId: RecordId;              // the draft or the cashier order
  orderSource: 'unattended' | 'cashier';
  receipt: {                      // allocated here, never changed
    number: ReceiptNumber;        // printed form
    outletCode: string; stationCode: string; businessDate: CalendarDate; counter: number;
  };
  service:                        // dine-in only for now (Joel, 2026-10-19; unattended rule 13)
    | { kind: 'unattended'; clip: TokenNumber; buzzer: TokenNumber;   // pax 1 (rule 16)
        orderNumber: OrderNumber }  // e.g. "A27": the station's letter and its own count from 1, per business day (section 8, ruling 9)
    | { kind: 'cashier'; diningOption: 'dine-in'; pax: number; staffId: StaffId; shiftId: ShiftId };
  currency: CurrencyCode;         // R-003; one per bill
  display: 'exclusive' | 'inclusive';          // per legal entity, as it stood
  lines: BillLine[];
  discounts: Discount[];
  serviceCharge: { rateBp: number; taxBase: 'outside' | 'inside'; amount: Sen };
  tax: {
    scheme: 'MY service tax' | 'SG GST';       // from the market
    registered: boolean;                       // not registered: no tax lines
    classes: { taxClass: TaxClass; rateBp: number; taxableBase: Sen; tax: Sen }[];
  };
  rounding: { rule: 'nearest 5 sen, half-up'; amount: Sen };   // every bill, no switch
  totals: {                       // the five amounts; equal to the sums of lines by invariant
    menuAmount: Sen; discounts: Sen; netSales: Sen; serviceCharge: Sen; tax: Sen;
    totalSales: Sen; rounding: Sen; collected: Sen;
  };
  tender: {
    kind: 'confirmed';            // 'recorded' joins when cashier kinds are enabled
    attemptId: RecordId; paymentEventId: EventId;
    family: TenderFamily;         // card | qr (cash later)
    rail: RailKind; brand: RailBrand;          // e.g. card/visa, qr/duitnow
    amount: Sen;                  // equals totals.collected
  };
  member:
    | { kind: 'none'; reason: 'not scanned' | 'cloud unreachable' }
    | { kind: 'identified'; identificationId: RecordId; memberId: RecordId;
        tier: { tierId: RecordId; revision: number } | null;          // as CRM answered at identification
        points: { policy: { policyId: RecordId; revision: number }; previewed: number } | null };
  eInvoice: {
    submissionMode: 'consolidated' | 'per receipt';                    // legal entity default, as it stood
    buyerCaptureId: RecordId | null;                                   // cashier only, before tender
  };
  versions: { menu: number; settings: number; app: AppVersion; device: DeviceModel };
  steps: {                        // copies of earlier station events: one read gives every duration
    started: Step; memberIdentified: Step | null; weightLocked: Step | null;
    voucherHeld: Step | null; paymentStarted: Step; paymentConfirmed: Step;
  };                              // Step = { eventId: EventId; at: Instant }; at = station clock
};

type BillLine = {
  lineId: LineId;
  parentLineId: LineId | null;    // a priced choice under its bowl; prints indented
  product: {
    productId: RecordId; menuRevision: number;
    name: { en: string; zh: string };          // snapshot, both kept; the receipt prints en only
    category: 'food' | 'drink';                // what "food only" reads
    classificationCode: string;                // e-invoice, default '022', snapshot
  };
  quantity:
    | { kind: 'weighed'; netGrams: number;
        tariff: { tariffId: RecordId; revision: number; senPer100g: number };
        weighedAmount: Sen;                    // half_up(netGrams x senPer100g / 100)
        minimumCharge: { amount: Sen; applied: boolean } | null;
        weightLock: { eventId: EventId; instrumentId: RecordId; minGrams: number; intervalGrams: number } }
    | { kind: 'count'; count: number; unitPrice: Sen };
  modifiers: { modifierId: RecordId; revision: number; group: ModifierGroup; name: { en: string; zh: string } }[]; // zero-price only
  remarks: RemarkId[];
  menuAmount: Sen;
  discountShares: { discountId: RecordId; amount: Sen }[];
  discountedValue: Sen;
  serviceChargeShare: Sen;
  taxClass: TaxClass; taxRateBp: number; taxableAmount: Sen; tax: Sen;
};

type Discount = {
  discountId: RecordId;
  scope: 'line' | 'bill';         // bill scope is allocated to eligibleLineIds by largest remainder
  source:
    | { kind: 'voucher'; voucherId: RecordId; holdId: RecordId; campaignId: RecordId;
        offer: { offerId: RecordId; revision: number }; benefit: Benefit;   // as issued
        conditions: { foodOnly: boolean;
          minSpend: { required: Sen; actual: Sen } | null;
          minGrams: { required: number; actual: number } | null } };
    // later, each a version bump: member price, named promotion, manual (cashier, reason code + override)
  name: { en: string; zh: string };            // what prints under the item
  eligibleLineIds: LineId[];
  faceValue: Sen;                 // what the benefit is worth before any cap
  amount: Sen;                    // what was given
  capped: 'no' | 'at line' | 'at benefit cap';
};
```

No field holds a phone, name, birthday or buyer detail (T05). Every string
above is a brand or a literal union, except the menu name snapshot, which is a
`ItemName` brand like CRM's (T02).

**Which view reads what.**

| View | Reads |
| --- | --- |
| Receipt | everything in section 7 |
| CRM visits, last visit, last outlet, spend | `member`, outlet, business day, event time, `totals.netSales` |
| CRM voucher redemption and lift | `discounts[].source` (voucher, hold, campaign), `amount`, `faceValue` |
| CRM points | `member.points.policy`, lines (category, discounted value), brand, currency |
| KDS ticket | lines, modifiers, remarks, grams, `service` tokens (never amounts) |
| WMS | lines: product, `netGrams` per base, counts, `weightLock` |
| AutoCount day posting | `totals`, `tax.classes`, `serviceCharge`, `rounding`, `tender.family` |
| KDS display, collection board | `service.orderNumber` |
| E-invoice | receipt number, snapshot, per-line figures, `classificationCode`, `eInvoice` |
| Landlord feed | `totals` (gross turnover is a selection of the five amounts) |
| Per-day summary, metric layer | totals, grams per base, `steps` durations |
| Agents | all of it, pseudonymous already |

## 3. Money

**Computation order** (ADR 0002 rule 3, unchanged). Line menu amount (weighed:
half_up at the sen; minimum charge replaces it when larger). Line discounts. Bill
discounts allocated to eligible lines by largest remainder. Service charge on the
discounted lines, apportioned by largest remainder. Taxable base per tax class
(discounted lines; plus the charge share only if `taxBase: 'inside'`). Tax once
per class, half-up, allocated back to the class's lines. Total sales. One bill
rounding. Tender.

**Stored, not derived.** Every amount the order produces is stored where it is
first produced: each line's menu amount, discount shares, discounted value,
charge share, taxable amount and tax; each class's base and tax; the charge; the
rounding; the totals. Every input is stamped: rates in basis points, the charge's
tax base, the display mode, the rounding rule, the currency, the money-rules
version. A reader never needs a setting or a lookup to recompute.

**Invariants the decider asserts before it emits** (so a wrong bill cannot be
written): line figures sum to bill figures (discounts, charge, tax per class);
`discountedValue = menuAmount - sum(discountShares)`; no discount exceeds its
eligible lines (`amount <= sum of eligible menuAmount after earlier discounts`);
`collected = totalSales + rounding = tender.amount`; rounding is the nearest
multiple of 5 sen.

**Rounding [money], ruled by Joel 2026-10-19.** Always nearest 5 sen, half-up,
the Bank Negara mechanism, on every bill and every tender family. No
rounding-mode setting, and no per-family switch: no outlet can turn bill
rounding off. The bill stamps the rule anyway (`rule: 'nearest 5 sen, half-up'`) so an audit
recomputes without knowing the date of the ruling, and a future market (SG) can
name its own.

**Decided in this note [money]:**

- A priced choice (a paid cooking style, an add-on) is its own line with a
  `parentLineId`. A zero-price modifier (spice) rides on its line. Reason: tax,
  charge and discount allocation, e-invoice lines and WMS all work per line, and
  a voucher's cap-at-line stays the bowl's own amount.
- A discount larger than its eligible lines is refused, never truncated
  silently: `discount exceeds its lines`. A voucher whose face value exceeds its
  line is capped at the line, recorded as `capped: 'at line'` with `faceValue`
  kept, which is voucher money rule 2 made visible.
  Amended 2026-11-18 (money rules version 2): Joel ruled on 2026-11-08 "0 is
  the floor even if discount is more than actual price", so an amount larger
  than its lines is now capped at them (`capped: 'at lines'`, face kept, the
  rest unused) and `discount exceeds its lines` is gone (fnb-pos
  `docs/spec/money-engine.md` rule 5 and case 3.6).
- Free grams: `faceValue = half_up(grams x senPer100g / 100)` at the bowl's own
  tariff; `amount = min(faceValue, bowl line menu amount)`.
- Percent off the bill (the referral's 10%, drinks excluded): computed on the
  eligible lines' value after line discounts, half-up, then capped by the
  offer's cap, then allocated to those lines.
- One voucher per bill: the decider refuses a second voucher source.
- Cost is not on the bill. POS does not know it, and spec rule 6 keeps WMS's
  model out of POS. Margin is the metric layer's join of bill lines with WMS's
  time-versioned cost at event time.

**Acceptance.** Each case below is written as a `bill issued` and must recompute
to the sen from the event alone, then reproduce its document fields.

| Case | Expected from the event |
| --- | --- |
| YGF 66978 (ADR 0002) | 3036 + 990 + 690 = 4716; tax 283 allocated 182 / 60 / 41; total sales 4999; rounding +1; collected 5000 |
| ADR 0002 worked bill | discount 647 allocated 304 / 99 / 69 / 175; charge 582 outside; tax 255 + 126; total sales 6782; rounding -2; collected 6780; e-invoice table in mvp.md to the sen |
| T1, T3, T4 | as findings.md section 4, charge outside; T4 bill-level tax 1054 (per line would give 1052) |
| T5 half-up | charge half_up(2244.5) = 2245; total sales 26037; **collected 26035, rounding -2** (Tanyu printed 260.40; differs by design) |
| T2 | total sales 9112; **collected 9110, rounding -2** (Tanyu printed 91.15; differs by design) |
| N1 to N4 | as printed: 11470, 23070, 9050, 9510 |
| R1 | the FOC 2670 on a 1780 line is refused `discount exceeds its lines`. The rest of R1's arithmetic (net 20153, SST 1209, charge 2015, collected 23375) is tested as a bill discount of 2670 allocated across lines. Amended 2026-11-18 (money rules version 2): the FOC is capped at 1780 (`capped: 'at line'`), face 2670 kept |
| Voucher rule tests (mvp.md) | 230 g at 450: menu 1035, voucher 450, line 585; 80 g: menu 360, voucher 360 `capped: 'at line'`, drink charged in full |
| Kiosk example (illustrative) | 520 g at 450 = 2340, voucher free 100 g = 450, dry-pot style child line 300, noodles 250; net 2440; tax half_up(146.4) = 146 allocated 113 / 18 / 15; total sales 2586; rounding -1; collected 2585 |

## 4. Membership, vouchers, points and tiers: who owns what

The bill records facts. It decides no CRM rule.

**Identification (CRM owns).** The customer scans the member QR at the unattended
station. The station issues CRM's `identify member` as a `device` actor (R-006),
which needs the cloud (Q11.1). The answer gives the station `identificationId`,
`memberId`, the tier as CRM holds it, the earn policy revision, and, for print
only, a masked display (name, last 4 of phone, points balance). The masked
display stays in station memory and is never written to any event. One phone is
one member by CRM's identity index; the bill only ever sees the member id. If
the cloud is unreachable, the bill says `member: { kind: 'none', reason: 'cloud
unreachable' }` and sells.

**Voucher (CRM owns terms and lifecycle; POS owns the money).**

1. The customer picks a voucher. The station asks CRM `hold voucher` (cloud).
   CRM checks every term (days, hours, first day, last day, outlet, brand,
   currency, one per member) and emits `voucher held { holdId, voucherId,
   memberId, identificationId, stationId, orderId }`. The answer carries the
   terms as issued.
2. The station computes the discount under section 3 and checks min spend and
   min grams itself, because they depend on the bowl. The bill stores the check
   inputs (`required`, `actual`).
3. The tender confirms. `bill issued` holds the discount line with the
   `holdId`. This is the atomic fact: the discount was given on this bill.
4. CRM reacts on ingest with `redeem voucher` as a `system` actor, keyed by
   `billId`: `voucher redeemed { holdId, billId, receiptNumber, amount,
   faceValue, currency }`. A second delivery is a no-op.
5. The draft expires, is cancelled, or its attempt is abandoned: the station's
   own event drives `voucher released { holdId, reason }`.

So redemption is not atomic with the bill across pillars, and does not need to
be: the bill is the truth, the hold guarantees no other station takes the
voucher, and the redemption is CRM's idempotent consequence.

**Points (CRM owns, later).** The bill feeds them and never computes the ledger.

- CRM reacts to `bill issued` with a member: `points earned { memberId, billId,
  lotId, points, basis, currency, policy, tierId, lapsesOn }`. One lot per bill.
- **Basis [money], ruled by Joel 2026-10-19: the bill amount before tax.** In
  sen: the sum of the eligible lines' `discountedValue`, which is menu amount
  less line discounts, less allocated bill discounts, less the voucher. It
  excludes SST and bill rounding. Service charge is excluded too (Joel,
  2026-10-20; moot at the pilot, whose rate is 0).
- **Rounding [money], ruled by Joel 2026-10-20: once, to the whole point:**
  `points = half_up(basis x pointsPerRinggit / 100)` on the basis in sen, so at
  1 per RM RM15.49 gives 15 and RM15.50 gives 16. This replaces the 10 sen step
  ruled on 2026-10-19 (mvp.md 2026-10-14 item 6), which at 1 per RM rounds
  twice. The record of that step, for the reasoning:
  `basis10 = half_up(basis / 10) x 10`, then
  `points = half_up(basis10 x pointsPerRinggit / 100)`. RM15.64 at 10 per RM gives 156;
  RM15.65 gives 157 (the deck's examples agree; its "nearest 5 sen" wording is
  wrong). At 15 per RM an odd count of 10 sen leaves half a point (RM15.70 gives
  235.5): half points round up (Joel, 2026-10-20), so 236.
- **Rate [money], ruled by Joel 2026-10-20: 1 point per RM** for Kampong Mala,
  a setting like every rate. At 1 per RM the 10 sen step rounded twice (RM15.45
  became RM15.50 and then 16 points, where one rounding gives 15), hence the
  one rounding above.
- **Fixed:** the two rules above, integer points, one lot per bill, the basis
  computed from stored bill figures. **Configurable (CRM settings):** points per
  ringgit per tier per market (optionally per brand), which lines count (food
  only by default), the lot life (365 days).
- A lot lapses on its last valid day, counted in the outlet's business days from
  the bill's business day: `points lot lapsed`. Spends take the oldest lots
  first. CONTEXT.md's word is "lapsed", never "expired".
- The receipt's "+N points" is the station's preview using the same function and
  the same policy revision, so CRM's later `points earned` equals it by
  construction. A mismatch is a defect, counted by the metric layer (expected
  zero).
- Tier is CRM's projection over earned points (the deck's Bronze, Silver
  3,000, Gold 6,000 assumed 10 per RM; at 1 per RM the same spend is 300 and
  600: the thresholds are settings, for the client to set). The bill stores only the tier CRM answered at
  identification, for print and for "tier at time of bill". The rule that moves
  a member between tiers never reads the bill's tier field.
- Points are never spent on a bill. They are spent only in the rewards store,
  which issues a voucher (the deck's 1,500 points = RM5 assumed 10 per RM; a
  setting). The bill then sees a voucher like
  any other. This keeps points out of tender, rounding, SST and e-invoice.

**Liability.** Points and money vouchers are a deferred-revenue obligation under
MFRS 15. The bill gives what the accountant needs: the basis, the currency, the
lot, and the voucher's face value against the amount given.

## 5. Offline and idempotency

- The station decides the bill alone. No cloud call sits between tender confirmed
  and `bill issued`. The receipt number comes from the station's own counter
  (state rebuilt from its stream), so it is gapless and unique by construction.
- `billId` is derived from `orderId`. The decider refuses `already a bill` for a
  second confirmation of the same order; the second confirmation is voided
  (payment rule 8) and the bill is untouched.
- Event ids are UUIDv7; ingest deduplicates on them, in the cloud and on the KDS
  (ADR 0012 D4). Every CRM reaction is keyed by `billId`, so replay and
  re-delivery change nothing.
- Identification and the hold need the cloud; the bill does not. If the WAN
  drops after the hold and before payment, the station still issues the bill with
  the voucher, because the hold was taken.
- **The hold's release [money].** R-006 lets the hold time out by a setting.
  That breaks offline: a station can confirm after the cloud's timer. So a hold
  is released by the station's own events (draft expired, staff cancel, attempt
  abandoned), seen on ingest. The cloud releases by timer only when it holds the
  station's stream past the order, or after a backstop of 7 days of silence (the
  station retention floor), with reason `station silent`. A `bill issued` that
  arrives after a backstop release still redeems, and if the voucher was redeemed
  elsewhere meanwhile, CRM records `voucher used twice` as an exception for a
  person, never silently.
- Clock: `eventTime` is the station's. Points lots, business day and e-invoice
  month follow the bill's business day, never `recordedTime`. The offset per
  ingest batch (R-009) corrects durations.
- A bill that reaches the cloud after the month's sweep lands in a
  supplementary document (e-invoice rule 7).

## 6. Corrections

Nothing edits a bill (ADR 0005 A.6). Each correction is its own event naming
`billId` and the receipt number.

| Event | When | Carries |
| --- | --- | --- |
| `tender attempt voided` | double confirm, or before the receipt prints | attempt id; the bill stays if another confirmation stands |
| `bill voided` | the only confirmation is voided before the receipt prints | reason code, actor; the receipt number stays used and prints as void in reports; drops from the consolidated document |
| `refund issued` | after, from the command center at a cashierless outlet (refund rule 9) | lines and quantities, each refunded figure copied from the bill's stored line, rounding only on a full refund, the refund tender, reason code, actor |
| `receipt printed` | first print and every reprint | copy number, reason on reprint, actor |
| `buyer captured` | request route, before month end | buyer capture id only (ADR 0005 Q5.2 b) |

CRM reactions: a refund reverses that bill's points (`points reversed`, from the
bill's own lot first). A redeemed voucher is not given back by a refund; staff
issue a new voucher if they want to (revoke reason `goodwill replaced` exists).

## 7. Receipt mapping

The receipt is a projection of `bill issued`, `payment confirmed`, `receipt
printed`, plus one lookup at print time: the masked member display from CRM
(none if erased). Print order is ADR 0002 rule 3.

| Receipt line | Field |
| --- | --- |
| Header: entity, SSM in both forms, outlet, address, phone, SST no. | snapshot (extended, section 9) |
| Receipt no., business day, time, station | `receipt.number`, envelope business day, `eventTime`, station |
| Order number, large | `service.orderNumber` |
| Clip and buzzer | `service.clip`, `service.buzzer` |
| Item, bold, English only (Joel, 2026-10-19) | `lines[].product.name.en` |
| Grams x tariff per 100 g, amount | `quantity.netGrams`, `tariff.senPer100g`, `menuAmount`; minimum charge note if `applied` |
| Modifiers and priced choices, indented | `modifiers[].name`; child lines by `parentLineId` |
| Discount under its item, named, amount in brackets | `discounts[].name`, `amount`, placed under `eligibleLineIds` (bill scope: one line under the subtotal block) |
| Subtotal (after discounts) | `totals.netSales` |
| SST 6% | `tax.classes` |
| Service charge 10% | `serviceCharge` (absent at the pilot, rate 0) |
| Rounding | `rounding.amount`, one compact line |
| Total | `totals.collected` |
| Payment: brand, last 4, approval, terminal, reference | `payment confirmed` (rail rule 10); which fields must print is open |
| Member bar: masked name, last 4, tier, +points, balance | lookup (name, last 4, balance), `member.tier`, `member.points.previewed` |
| Voucher used | the voucher discount's `name` |
| Prepaid balance | absent until prepaid exists |
| E-invoice request QR + caption | URL keyed by `receipt.number` and outlet |

## 8. Decisions

**Ruled by Joel on 2026-10-19:**

1. `bill issued` is its own kind, emitted with `payment confirmed` in one
   append. Adds one event to mvp.md's list.
2. The member id goes on the bill. This reverses mvp.md "WMS and CRM" rule 7,
   CRM rule 1 and ADR 0005 B.3's example (section 9, to amend).
3. Points are never spent on a bill, only through rewards-store vouchers.
4. Earn policy as in section 4: the basis is the bill amount before tax,
   rounded to the nearest 10 sen (replaced by ruling 13); one lot per bill; lapse counted in business
   days; the receipt's "+N points" is the station's preview under the policy
   revision the bill names.
5. The voucher hold is released by the station's events, with a 7-day
   backstop, not a short cloud timer. Amends R-006.
6. Bill rounding is always nearest 5 sen, half-up. The per-tender-family switch
   is removed (ADR 0002 rule 8, to amend).
7. The receipt prints English names only. The bill keeps both names.
8. Dine-in only for now: no takeaway at any station.

**Ruled by Joel on 2026-10-20:**

9. **The order number** is the station's letter and the station's own count
   from 1 ("A1", "A2", ... "A143"), with no upper limit, reset at the start of
   each business day. Each kiosk mints its own, so it needs no coordination
   offline (ADR 0006). It is for calling the order, not for identity: two days
   can both have an "A27". Every bill keeps its unique identity in `billId`
   (one per order, never reused) and its unique receipt number (outlet,
   station, business date, counter), and the e-invoice, refunds, CRM reactions
   and audit key on those, never on the order number. It sits beside the clip
   and buzzer, which keep their plain physical numbers. CONTEXT.md needs a
   name for it that is not the avoided "order number" sense of the receipt
   number (section 9).
10. **[money] Service charge is not in the points basis**: points are earned on
    the bill amount before tax and before service charge.
11. **[money] Half points round up** (RM15.70 at 15 per RM gives 236; under
    ruling 13 the half is on the basis in sen).
12. **[money] 1 point per RM** for Kampong Mala (a setting; ruled 2026-10-20).
13. **[money] Points round once**, half-up to the whole point on the basis in
    sen: `points = half_up(basis x pointsPerRinggit / 100)`. Replaces the 10 sen
    step of ruling 4.

**Open, for Joel:** none in this note.

**Asked on 2026-10-20 and answered by ruling 13:**

- **D. One rounding or two.** With 1 point per RM, rounding the basis to 10 sen
  and then the points to a whole point rounds twice (RM15.45 gives 16, not
  15). Recommend one rounding on the bill's sen: `points = half_up(basis x
  pointsPerRinggit / 100)`, so RM15.49 gives 15 and RM15.50 gives 16. This
  replaces the 10 sen step of ruling 4 (the deck's rule, made for 10 per RM,
  where the two agree).

**The questions as asked on 2026-10-19** (answered by rulings 9 to 11, kept for the reasoning):

- **A. The order number.** Joel wants an order number like "A27" on the
  station screen and the receipt; the details are not answered. It conflicts
  with CONTEXT.md: the order identity token is a physical clip and buzzer,
  "never a number a station mints", and "order number" is an avoided term
  (for the receipt number). The sketch keeps `service.orderNumber` as
  provisional. To settle: who mints it (the station from its own counter, with
  a station prefix such as "A", needs no coordination; an outlet-wide sequence
  needs one, which ADR 0006 avoids), when it resets (per business day), whether
  it replaces the clip and buzzer or sits beside them, and its CONTEXT.md name.
- **B. Service charge in the points basis.** "Before tax" does not say whether
  the service charge counts. Recommend it does not (it is not food spend). Moot
  at the pilot, whose rate is 0.
- **C. Half points at 15 per ringgit.** Rounding the basis to 10 sen leaves half
  a point at Silver (RM15.70 x 15 = 235.5). Recommend half-up on the points too.

**Made in this note, not yet ruled** (recommendation stands unless Joel says
otherwise): priced choices are child lines; min spend is checked on the
eligible lines' menu amount before the voucher; a refund reverses points and
never gives back a voucher.

**Blocked on NGJ / Kampong Mala** (findings.md section 6; the bill stores the
fact either way, so none blocks the shape):

- Q2 service charge outside the SST base: already the default (ADR 0002,
  2026-10-13); the pilot charges none.
- Q3 member price at opening: a discount source kind added by version later.
- Q4 member block: last 4 only, full or first name, tier and points shown.
- Q5 prepaid balance line before a top-up: omit or RM0.00.
- Q6 what the e-invoice QR opens; whether it prints from opening (mvp.md open).
- Q8 the R1 FOC: we refuse a discount larger than its lines.
- Q10 discount names for promotions; a "You saved" line.
- Card receipt fields the schemes require when the terminal prints nothing
  (MIX.md placeholders): acquirer research.

**E-invoice items left open, not decided here:** whether Kampong Mala's entity
is in scope (#9); whether AutoCount submits today (ADR 0010 Q10.4); the three
parked rulings (inclusive display mapping, partial-quantity refund split, refund
before the consolidated document validates); LHDN wording on the receipt
(verify-with-industry row 2.5).

## 9. What this changes

To amend, from Joel's rulings of 2026-10-19:

- **mvp.md "WMS and CRM" rule 7 and CRM rule 1:** the bill carries the member
  id. "WMS and CRM" rule 1 ("no event is added") gains `bill issued`.
- **ADR 0005 B.3:** the example "a membership attaches to a bill by its receipt
  number" becomes the member id on the bill.
- **ADR 0002 rule 8, mvp.md money rule 8, CONTEXT.md "Bill rounding" and
  "Tender family":** bill rounding is always on, nearest 5 sen, for every tender
  family; the per-family setting goes, with its configuration row.
- **R-006:** the hold release rule of section 5.
- **Receipt language:** English only, replacing MIX.md "from the outlet's
  receipt setting" and findings.md 5.7.
- **CONTEXT.md, from the 2026-10-20 rulings:** the order identity token ("never
  a number a station mints") gains the station-minted call number of ruling 9,
  beside the clip and buzzer, under a name that is not the avoided "order
  number"; mvp.md's points rules gain service charge excluded and half points
  up (rulings 10 and 11).

Other changes:

- **mvp.md:** add `bill issued` (and `bill voided`) to the event list; CRM rule 6
  is superseded by the 2026-10-14 rulings; money rule 8 "both totals print"
  becomes one compact rounding line (findings C3); drop the stale sentence that RestoSuite parity is "open until a
  RestoSuite receipt is compared"; voucher money rule 2 ("the soup's own
  tariff") generalised to the offer's benefit at the bowl's tariff.
- **ADR 0002 rule 7** needs nothing: the default already moved outside on
  2026-10-13, so the brief's "C1 contradiction" is resolved.
- **contracts:** `TaxIdentitySnapshot` gains BRN in both forms, entity address,
  outlet address and phone, MSIC (receipt header, e-invoice rule 3); `Money`
  with currency (R-003); the `market.ts` comment "the currency is the group's,
  never per amount" goes.
- **CRM:** `identify member` accepts `device` at an unattended station (R-006);
  `hold voucher`, `voucher held`, `voucher released`; `redeem voucher` becomes a
  `system` reaction to `bill issued`, and `voucher redeemed` v5 adds `holdId`,
  `billId`, `receiptNumber`, `amount` given beside `faceValue`, currency. Points:
  `points earned`, `points lot lapsed`, `points reversed`, earn policy revisions.
- **CONTEXT.md:** add **Bill** (an order a confirmed or recorded tender paid,
  known by its receipt number, never edited) and **Points lot**. Reconcile
  **Base** with Kampong Mala's one per-100 g price per brand, where the cooking
  style is a priced choice. Name the order number once open question A is
  settled.
- **Blueprint:** ruling R-024 records this note, approved by Joel 2026-10-19.

## Contradictions found in the sources

1. findings.md C1 and C4 are stale. ADR 0002 and mvp.md moved the charge outside
   and SST first on 2026-10-13.
2. mvp.md "no member slot in the bill" vs the brief's "member id on the bill"
   (decision 2).
3. Points rounding: "nearest 10 sen" (mvp.md) vs "nearest 5 sen" (deck), and
   the basis three ways. Resolved by Joel 2026-10-19: nearest 10 sen, before
   tax.
4. CONTEXT.md "Base ... priced by its tariff" vs the 2026-10-15 ruling (one
   price per 100 g per brand; cooking method a priced add-on).
5. MIX.md "one language per receipt" vs findings.md 5.7 "bilingual item names".
   Resolved by Joel 2026-10-19: English only.
6. The design boards show a station-minted order number ("A27") and a
   "Takeaway" KDS ticket. Takeaway is resolved (dine-in only). The order number
   is open question A: Joel wants it, and CONTEXT.md says tokens are physical,
   never minted, with "order number" avoided.
7. CONTEXT.md lists five actor kinds; contracts has six (`member`).
8. R-006's hold timeout vs the offline guarantee (section 5).
9. CRM's `identify member` refuses outside a cashier station, while the
   2026-10-15 ruling has no staff till (known, R-006).
10. fnb-pos `main` is behind: the member and voucher terms and the journeys live
    only on `fm/crm-campaign-journeys`.
11. CRM's refusal `expired` uses a word CONTEXT.md avoids for vouchers
    ("lapsed").
