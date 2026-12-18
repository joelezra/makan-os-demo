# makan-os vision

This file is for every person and agent who builds makan-os. Read it before you start work in any pillar, and come back to it whenever a choice isn't obvious. When this file and a pillar's own notes disagree, this file wins until Joel changes it.

## Where we are going

> **Every sale, every gram of stock and every ringgit, accounted for automatically, so the numbers always match and you know why.**

Every order, every gram and every ringgit is captured once, where it happens, and reconciles by itself, so the owner never has to wonder where something went. The ambition is variance down to zero, and the reason behind every number that is left. Each pillar below exists to make one part of that headline true.

### Joel's words, the source of this headline

In Joel's words, makan-os is an end-to-end system that helps an F&B operation "always have answers to their data". It captures data end to end, from the supplier's delivery to the guest's bowl to the books, so that:

- there are "minimal variances, minimal waste", and "maximum efficiency of operations";
- finance, inventory and sales agree with each other, with "minimal variances, or none if possible";
- marketing is intelligent because it learns from customer data: what each guest likes to eat, what gets ordered often, and the busiest and quietest periods;
- "maybe intelligent staffing later on": the right people on shift for the demand.

Kampong Mala at TRX, for SC Group, is the first proof. The outlet goes live in mid-January 2027. After that, makan-os is sold to other F&B businesses, whole or by module. WMS must also work on its own, for a business that buys only WMS.

### What comes first when goals pull apart

Joel's order of priorities:
1. Money, order and stock data integrity.
2. Customer and staff experience.
3. Agent experience: clean contracts and typed schemas.
4. Speed and cost.
5. Elegance.

When a long-term architectural choice and an existing spec disagree, choose the better long-term architecture and say why in NOTES.md. Renames are acceptable when they make the system clearer.

### What "accounted for automatically" means in practice

Every number an owner or manager sees can be traced back to the events that made it. Every difference between two numbers that should agree (stock counted against stock expected, cash settled against bills, sales sent to the mall against sales rung) is visible, has an owner and has a reason. A pillar is not done with a feature until its numbers can be explained this way.

### Joined data is the point

Joel: "always think about how the data collected can provide value to customers/business owners when joined across the entire system stack". Each pillar's data is worth most where it meets another's. The first example to build is the live ready time:

- **Kitchen** predicts when each order will be ready from its queue, each item's cook time, the number and kind of bowls, the kitchen's pace and the crew's on-time incentives, and records the prediction as it changes. The KDS already predicts it for its pressure signal; guests don't see it yet.
- **Counter and Payments** prints the receipt with its cashback QR, good for 1 day.
- **Guests and Marketing** links the order to the member when they scan that QR and sign in, and their member page shows the order's status and its live ready time.
- **Online Ordering** shows the same live ready time on the order page after payment.

## The nine pillars

Each pillar is one long-lived project that owns its area. "Pillar" here means ownership. It is not the `pillar:` field in a feature manifest, which is the edition tag (WMS, POS, KDS, CRM, or `none` for the kernel). Rule F18 and the editions rely on that field, so it stays as it is. An owner field (or a CODEOWNERS-style file) records which project pillar looks after each folder.

| Pillar | Its part of the headline | Owns |
|---|---|---|
| 1. Counter and Payments | Every sale is captured exactly, paid exactly and settled exactly | bill-and-receipt, menu-catalogue, money-engine, token-pool; the staff credit tender at the kiosk; the `unattended` and future cashier station kinds; seams card-terminal, printer, scale, scanner, qr-payment |
| 2. Online Ordering | A phone order is as complete and trustworthy as a kiosk sale | the interactive order page (ordering-site), group orders later if there is a good reason, the site entry of the command center, seam online-payment (Curlec); delivery platform orders (GrabFood, foodpanda) |
| 3. Kitchen | Orders leave on time for their channel, and the kitchen's pace by hour is known | kitchen-display, with tickets sequenced by each channel's tolerable wait (dine in, takeaway, online pickup and delivery), the `kds` station kind; food safety checklists and logs |
| 4. Stock and Purchasing | Counted stock equals expected stock, and every gram of waste has a reason | wms, procurement and the supplier portal, the stock phone pages, the `stock` station kind |
| 5. Finance and Close | Sales, payments, stock and the books agree to the sen every day | business-day, reconciliation, the nightly reconcile, landlord-feed, suite-sales, accounts (AutoCount), reporting, e-invoice later; seams ledger and landlord-endpoint |
| 6. Guests and Marketing | Know each guest's tastes and timing, and bring them back with offers that measurably work | crm (members, sign-in, vouchers, referral campaigns, tiers and cashback, the rewards the game pays out), cash voucher cards, guest reviews; seams one-time-code, outbound-message, personalise |
| 7. Staff App and Workforce | Every crew member sees their shifts, their performance and their pay, and every station action is recorded against a person | the staff app (shifts, performance per shift and over a period, the monthly summary with incentives earned), crew, roster, incentives, the staff credit wallet and its QR; later intelligent staffing |
| 8. Game and Growth | Every play, share and claim is counted, and the visits it brings are known with their cost | bowl-weight-game and its pages; sign-in only to claim, with the browser remembered for 3 months; Instagram story share cards, friend challenges and invites; play counts and the growth funnel |
| 9. Platform and Stations | Every station sells offline and syncs exactly, and every pillar builds on one contract and one gate | packages contracts, domain, cloud, cli, command-center shell and kit, station, hardware-android, emulators; organisation, staff access, menu-item-list, feedback, offline-sync; seams station-event-store, cloud-link, peer-transport, station-login, issue-tracker, media-store; all of `tools/` and `.github/` |

## What each pillar hands to the others

These are the contracts between pillars. Each is an event or a projection in `@makan/contracts` or in the owning feature's manifest, never a private table or a screen's copy (rule J04). A change to one of these needs a review from every pillar that reads it.

| From | To | What | State today |
|---|---|---|---|
| Counter | Kitchen | Paid kiosk order handed to the kitchen; ticket received | Built |
| Counter | Finance | Bill issued, payments, refunds, terminal settlement | Built; Finance's readers are thin |
| Counter | Stock (through Finance's suite-sales) | Sold lines with item and weight, for stock taken out | Built at day close, kiosk bills only |
| Counter | Guests | Bills carrying the member who ordered (by member scan or the receipt's cashback QR, good for 1 day), vouchers redeemed | Receipt QR and vouchers built; member id on bills missing |
| Online | Kitchen | Online bill issued, with pickup or delivery and its quoted due time, which the KDS uses as the order's deadline | Built; the journey isn't proven |
| Online | Finance, Stock, Guests | Online bills, the same shape as kiosk bills | Missing: online bills reach only the kitchen |
| Kitchen | Counter, Online | Sold-out, through menu-catalogue's command | Built, but issued from KDS code |
| Kitchen | Counter, Online, Guests | Each order's live predicted ready time | Predicted inside the KDS for pressure; not shared or shown |
| Kitchen | Staff, Guests, Finance | Ticket and wait times per hour; bumps per crew member | Times built; per-person bumps need a staff PIN |
| Stock | Finance | Stock movements, waste, stock value, month-end pack | Built for the month-end pack |
| Stock | Counter | Item costs for menu-catalogue; low-stock warnings | Costs built; warnings not |
| Finance | Every pillar | A closed day and each unexplained difference, assigned to the pillar whose events caused it | Not built |
| Guests | Counter, Online | Member identity, voucher holds, automatic offers, cashback | Built for the kiosk |
| Staff | Counter, Kitchen | Who is on shift, so actions are recorded against a person | Missing: actions are recorded against the device |
| Staff | Counter | The staff credit wallet and balance; Counter's kiosk reads a staff QR at review-order and payment, then the crew member types a short PIN; a diner sees no staff button | Specified in fnb-pos `staff-app.md`; not built |
| Counter | Finance | Staff credit as its own tender, never cash or a discount | Not built |
| Staff | Finance | Hours worked and the month's incentive totals | Not built |
| Guests | Game | One-time-code sign-in, members, rewards and referral campaigns | Built in crm; game and crm import each other |
| Game | Guests | Players who signed in, their plays, reward claims | Plays tracked per browser; not joined to members |
| Platform | Every pillar | The contract, the organisation (group, outlets, edition, stations), staff access, the shared item list, the station runtime, sync, the gate | Built, except the station-to-cloud upload loop |

## What no pillar covers fully yet

A full F&B operating system needs these too. Each has an owner now, but little or nothing is built.

| Capability | Owner |
|---|---|
| Delivery platform orders (GrabFood, foodpanda) reaching the kitchen, stock and the books | Online Ordering |
| Food safety: opening and closing checklists, fridge temperatures, cleaning logs | Kitchen |
| Forecasting: a suggested order and prep from expected sales | Stock and Purchasing |
| Guest reviews (Google and in store) taken in, for marketing and for incentives | Guests and Marketing |
| Supplier invoices and payments (accounts payable) | Stock and Purchasing for the three-way match, Finance and Close for payment |
| Payroll and tax from the month's hours and incentives | Staff App and Workforce, later |
| Device health (tablets, printers, the terminal, the scale) and setting up a new business on makan-os | Platform and Stations |

## Rules every pillar follows

1. **Events are the truth.** Every change of state is an event a decider emits from a command. Every screen, report and file is a projection of events. Deciders read the command's `issuedAt`, never a clock. Outside systems sit behind a seam (J04, E01).
2. **Stay in your folders.** Change only what your pillar owns. When you need something from another pillar, ask for it through the coordinator with the contract change you need, and let that pillar make it. A shared piece (contracts, the gate, the kernel features) changes through Platform and Stations.
3. **Keep the editions whole.** WMS features never import POS, KDS or CRM features, or the other way round (F18). A feature that needs two editions lives in the pillar that joins them, as suite-sales does.
4. **Names are Joel's to approve.** Domain words come from fnb-pos `CONTEXT.md`, and code spelling from `docs/glossary/`. Joel approves every new command, event, record, projection and refusal name before the PR that introduces it merges.
5. **Journeys come from one table.** Journey ids and promises live in the Journeys table of fnb-pos `docs/spec/mvp.md`. A pillar proposes rows there and never invents a journey in code.
6. **A journey is proven only when its recipe passes with a recorded run.** Every module (a feature, a seam, an app) has a `VERIFY.md` beside its code, in the recipe format of the `verify` skill: the role, what "working" means for that role, the steps from the front door, and what the run records. The pillar that owns the module writes and keeps it. The journey's recipe itself stays in `features/<f>/checks/`, so the gate keeps enforcing it (F09, F15), and its recording sits in `features/<f>/checks/fixtures/<name>/` as the `record-replay` skill describes. A journey with no recipe in a VERIFY.md, or with no recorded passing run, is not proven, whatever else says so.
7. **Use the shared skills, in this order.** `.claude/skills/verify` (check a change through the front door, as the role that uses it, red then green), `.claude/skills/record-replay` (record inputs, clock and seed while you verify a new or changed flow), then `.claude/skills/pr-flow` (raise the change). They arrive with makan-os PR 692. The recorder and replay runner they describe are not built yet; Platform and Stations builds them, and until then keep the recipe lines, `--at` instants and seed with each log.
8. **Business choices are settings.** Any choice that is the business's to make (a price, a reward, a cap, a schedule, a threshold) is set in the command center from options the feature declares. Code holds only the default and the allowed range (J02).
9. **Prices for weighed items read per 50 g.** Every price a customer sees reads like RM3.50/50g (J03).
10. **Branches and merging.** Integration branches move without Joel while the gate is green and nothing breaks; no-mistakes runs only on PRs into `main` (makan-os PR 693). `main` is Joel's: only he merges to it. Whatever the branch, anything touching money, stock, prices, prizes or a product journey goes to Joel before merge, a PR gets at most three review rounds before you stop and report what is left, and you never merge your own PR (NOTES.md, `pr-flow`). An independent review checks the affected modules every few merges. At each major milestone, bring Joel proof of work so he can check it against this vision.
11. **Write decisions down.** A standing rule for every change goes in the repo's `NOTES.md`, with its reason. A decision about your own pillar goes in `docs/decisions/<pillar>.md`, one line each: the date, what was decided, why, and who decided.
12. **Measure your goal against the headline.** Every pillar names the figures that show its part of the numbers matching and explained (variance, unexplained differences, time) (see each pillar's instructions) and keeps them visible in the command center or the showroom.
13. **Join the data.** Every pillar names what it adds to the joined data and what it takes from it (the "Other pillars" part of its instructions), and before building asks what a guest or an owner gains when its data meets another pillar's.

## Where things live

- This vision: `VISION.md` at the repo root.
- Standing rules and their reasons: `NOTES.md`. How to work in the repo: `AGENTS.md`.
- The shared skills: `.claude/skills/verify`, `record-replay`, `pr-flow`; the record-and-replay plan: `docs/testing/record-replay.md`.
- Each module's proofs: its `VERIFY.md`, beside its code; recordings in its `fixtures/`.
- Each pillar's decisions: `docs/decisions/<pillar>.md`.
- Product promises: fnb-pos `docs/spec/mvp.md` (journeys) and `CONTEXT.md` (words).
