# POS

Selling at an outlet: the draft order at a station, payment, the bill and its receipt, the business day, buzzers and clips, and the landlord's sales feed.

## Terms

| Term | Meaning |
|---|---|
| draft | An order being put together at a station, before it is paid. It ends paid (a bill) or ended |
| bowl | One weighed bowl in a draft: a base, a spice and what was picked |
| tender attempt | One try at paying a draft by one rail (card, e-wallet, cash) |
| rail | A way to pay: card, e-wallet QR, cash, voucher |
| bill | See shared.md. Issued once a draft is paid, named by `BillId` |
| receipt number | See shared.md (`ReceiptNumber`, `A-20261118-0001`) |
| token | A buzzer or a clip handed to a diner, numbered by `TokenNumber` (shared.md). Never a tag |
| token pool | The tokens an outlet owns |
| settlement | A card terminal closing its batch for a business day |
| refund | Money paid back against a bill; the bill stands |
| refund reason list | The reasons a manager picks from when recording a refund, kept by the owner in the command center |
| landlord sales feed | The daily sales file a mall landlord asks of an outlet |

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `bill-and-receipt`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `abandon attempt` | gives up on a payment that never answered | `tender attempt abandoned`, `draft ended` |
| `apply card` | scans a cash voucher card for the order | `card applied` |
| `apply terminal check` | sorts out a stuck payment it holds as the manager found it on the card terminal, or says why it did not | `terminal check applied`, `bill issued`, `terminal check not applied` |
| `apply voucher` | uses one of their vouchers on the order | `voucher applied` |
| `confirm zero bill` | confirms an order that costs nothing after its discount | `bill issued` |
| `end draft` | ends an order with no bill | `draft ended` |
| `lift weight lock` | goes back to change the order | `weight lock lifted` |
| `pick base` | picks the soup or dry base | `base picked` |
| `pick options` | picks the options of the bowl being added, such as add-ons | `options picked` |
| `pick spice` | picks how spicy | `spice picked` |
| `record rail answer` | records what the card terminal answered | `payment confirmed`, `bill issued`, `payment declined`, `payment not sent`, `tender attempt parked`, `draft ended`, `late rail answer recorded` |
| `record receipt not printed` | notes that a receipt did not print, and why | `receipt not printed` |
| `record receipt printed` | notes that a receipt came out of its printer | `receipt printed` |
| `record refused answer` | records that it could not record the card terminal's answer, so the manager is told | `rail answer refused` |
| `record terminal check` | records what the card terminal shows for a stuck card or QR payment: paid, not charged, or taken back by hand | `terminal check recorded` |
| `record void answer` | records whether the terminal took the payment back | `tender attempt voided`, `tender attempt void not confirmed` |
| `record voucher answer` | records what the members system answered when it gave a voucher back or used it up for a paid bill | `voucher given back`, `voucher redeem confirmed`, `voucher redeem refused` |
| `remove bowl` | takes a bowl off the order | `bowl removed` |
| `remove card` | takes the cash voucher card off the order, when the diner removes it or it cannot be used | `card removed` |
| `remove voucher` | takes the voucher off the order, when the diner removes it or it cannot be used | `voucher removed` |
| `reprint receipt` | prints a copy of a paid order's receipt, marked COPY | `receipt reprint asked` |
| `resolve attempt` | asks the card terminal again about a payment with no answer | `payment confirmed`, `bill issued`, `payment declined`, `tender attempt parked`, `draft ended`, `late rail answer recorded` |
| `review order` | opens the bill on the order | `order reviewed` |
| `send void` | sends the terminal a payment to take back, and asks staff to finish it there | `tender attempt void sent` |
| `set failed payment limit` | sets how many failed payments end an order | `failed payment limit set` |
| `set item count` | adds or takes off an add-on or a drink | `line added`, `line quantity changed`, `line removed` |
| `set minimum weight` | sets the lightest bowl the kiosk takes | `minimum weight set` |
| `set orders without a bowl` | allows or stops orders of only drinks and snacks | `orders without a bowl set` |
| `set receipt printing` | sets whether a kiosk prints every receipt or only when staff ask | `receipt printing set` |
| `set tax registration` | sets whether the outlet is registered for SST | `tax registration set` |
| `set station idle times` | sets how long a kiosk waits before it asks a diner to continue, and how long it counts down | `station idle times set` |
| `set tariff unit` | set whether the kiosk showed the bowl price per 50 g or per 100 g, before every price was per 50 g; no longer declared, not reused. **kept** | `tariff unit set` |
| `start draft` | starts an order at the kiosk | `draft started` |
| `start tender attempt` | pays by card or QR | `payment attempted` |
| `weigh bowl` | adds the bowl on the scale to the order, at its weight | `bowl added` |
| `record refund` | records a refund made on the card terminal or in the acquirer's site, against the lines of the bill it repays, with a reason from the refund reason list; the amount comes from the bill (PR 331) | `refund recorded` |
| `set refund reasons` | sets the refund reason list a manager picks from (PR 331) | `refund reasons set` |
| `send settlement` | asks the kiosk's card terminal to settle the closed business day, once, when no payment is open on it (PR 332) | `settlement sent` |
| `record settlement answer` | records what the card terminal answered the settlement (PR 332) | `settlement answered` |

### Events

| Name | Meaning |
|---|---|
| `base picked` | A diner picked the base |
| `bill issued` | The order became a paid bill with a receipt number |
| `bowl added` | A bowl was weighed, priced and added to the order |
| `bowl removed` | A bowl left the order |
| `card applied` | A cash voucher card is on the order |
| `card removed` | The cash voucher card came off the order |
| `draft ended` | An order ended with no bill |
| `draft started` | A diner started an order |
| `failed payment limit set` | The number of failed payments that end an order changed |
| `late rail answer recorded` | The card terminal answered after the payment was given up |
| `line added` | An add-on or drink joined the order |
| `line quantity changed` | How many of an add-on or drink changed |
| `line removed` | An add-on or drink left the order |
| `minimum weight set` | The lightest bowl changed |
| `order reviewed` | A diner opened the bill |
| `orders without a bowl set` | Whether the kiosk takes an order with no bowl changed |
| `payment attempted` | A diner started paying |
| `payment confirmed` | The payment went through |
| `payment declined` | The payment was declined |
| `payment not sent` | The payment never reached the bank: nothing was charged |
| `rail answer refused` | The kiosk could not record the card terminal's answer: a bill or a void is still owed and the manager is told |
| `receipt not printed` | A receipt did not print; the diner asks staff for a copy |
| `receipt printed` | A receipt came out of the kiosk printer |
| `receipt printing set` | When a kiosk prints receipts changed |
| `receipt reprint asked` | A staff member asked for a copy of a receipt |
| `options picked` | A diner picked the options of the bowl being added; they join the bowl when it is weighed |
| `spice picked` | A diner picked the spice |
| `station idle times set` | How long a kiosk waits before it asks a diner to continue changed |
| `tariff unit set` | The kiosk showed the bowl price per a different weight (before every price was per 50 g); read only, never emitted. **kept** |
| `tax registration set` | The outlet's SST registration was set |
| `tender attempt abandoned` | A payment never answered and was given up |
| `tender attempt parked` | A payment had no answer and waits, holding its buzzer |
| `tender attempt void not confirmed` | A payment was not taken back: the manager is told |
| `tender attempt void sent` | A payment to take back is waiting at the terminal for staff |
| `tender attempt voided` | A payment was taken back |
| `terminal check applied` | The kiosk sorted out a stuck payment as the manager found it on the card terminal |
| `terminal check not applied` | The kiosk did not act on what a manager found on the card terminal, and says why |
| `terminal check recorded` | A manager recorded what the card terminal shows for a stuck payment, for its kiosk to act on |
| `voucher applied` | A member's voucher is on the order |
| `voucher given back` | The kiosk gave a voucher back to the members system, so it can be used again |
| `voucher redeem confirmed` | The members system confirmed it used up the paid bill's voucher, so it cannot be used again |
| `voucher redeem refused` | A paid bill used a discount the members system would not redeem |
| `voucher removed` | The voucher came off the order |
| `weight lock lifted` | The diner went back to change the order |
| `weight locked` | The bowl was weighed and priced (an order from before several bowls) |
| `refund recorded` | A refund of a paid bill was recorded, with the lines it repays and each one's share; the bill stands (PR 331) |
| `refund reasons set` | The refund reason list changed (PR 331) |
| `settlement sent` | The kiosk asked its card terminal to settle the day's card payments (PR 332) |
| `settlement answered` | The card terminal answered the settlement (PR 332) |

### Projections

| Name | Meaning |
|---|---|
| `draft-payments` | looks at the payments on each order |
| `drafts` | looks at the orders being built |
| `failed-payment-limits` | looks at each outlet's failed payment limit |
| `issued-receipts` | looks at each paid order and whether its receipt printed |
| `minimum-weights` | looks at the lightest bowl per outlet |
| `open-drafts` | looks at the orders a kiosk has not finished |
| `orders-without-a-bowl` | looks at whether each outlet takes orders with no bowl |
| `payment-follow-ups` | looks at the payments a kiosk still has to close or void, and the terminal answers it could not record |
| `receipt-counters` | looks at the last receipt number on each kiosk |
| `receipt-printing` | looks at when each outlet prints receipts |
| `station-idle-times` | looks at how long each outlet's kiosks wait before they ask a diner to continue |
| `tariff-units` | looked at the weight each outlet showed its bowl price per, before every price was per 50 g; no longer declared, not reused. **kept** |
| `tax-registrations` | looks at each outlet's SST registration |
| `tender-attempts` | looks at each payment and where it stands |
| `terminal-checks` | looks at what managers found on the card terminal for a kiosk's stuck payments that the kiosk has not acted on yet |
| `bill-refunds` | looks at each paid bill, how much of each line was refunded, and the refunds recorded against it (PR 331) |
| `refund-reasons` | looks at the group's refund reason list (PR 331) |
| `settlements` | looks at each kiosk's latest card terminal settlement, what the close slip shows for it (settled, not settled or unknown), and the payments still open on its terminal (PR 332) |

### Refusals

| Name | Refused by |
|---|---|
| `answer for another attempt` | `record rail answer`, `resolve attempt` |
| `approval code required` | `record terminal check` |
| `attempt closed` | `abandon attempt`, `record rail answer`, `resolve attempt` |
| `attempt open` | `confirm zero bill`, `send settlement`, `start tender attempt` |
| `base offers no spice` | `pick spice` |
| `bowl under minimum weight` | `weigh bowl` |
| `choice not allowed` | `pick options`, `weigh bowl` |
| `clips do not match the bowls` | `confirm zero bill`, `start tender attempt` |
| `discount not checked` | `confirm zero bill`, `start tender attempt` |
| `draft ended` | `apply card`, `apply voucher`, `confirm zero bill`, `end draft` and 11 more |
| `due is not zero` | `confirm zero bill` |
| `due is zero` | `start tender attempt` |
| `last bowl still on the scale` | `weigh bowl` |
| `no base picked` | `pick options`, `weigh bowl` |
| `no bowl on the order` | `review order` |
| `no bowl on the scale` | `weigh bowl` |
| `no legal entity` | `confirm zero bill`, `start tender attempt` |
| `no receipt letters` | `confirm zero bill`, `start tender attempt` |
| `no spice picked` | `weigh bowl` |
| `no void sent` | `record void answer` |
| `not a base on the menu` | `pick base` |
| `not a spice on the menu` | `pick spice` |
| `not an add-on or drink on the menu` | `set item count` |
| `not with a voucher` | `apply card` |
| `not with a voucher card` | `apply voucher` |
| `no legal entity` | `confirm zero bill`, `start tender attempt`: a live outlet has no legal entity in force on its business day (PR 539) |
| `nothing on the order` | `review order` |
| `nothing to void` | `send void` |
| `order holds the most bowls` | `weigh bowl` |
| `over the bill ceiling` | `start tender attempt` |
| `payment started` | `apply card`, `apply voucher`, `end draft`, `lift weight lock` and 2 more |
| `scale not steady` | `weigh bowl` |
| `scale reading failed` | `weigh bowl` |
| `second card` | `apply card` |
| `sold out` | `pick base`, `set item count`, `weigh bowl` |
| `tax setting missing` | `confirm zero bill`, `start tender attempt` |
| `terminal not live` | `start tender attempt` |
| `unknown attempt` | `abandon attempt`, `record rail answer`, `record refused answer`, `record void answer` and 2 more |
| `unknown bill` | `record receipt not printed`, `record receipt printed`, `record refund`, `reprint receipt` |
| `unknown bowl` | `remove bowl` |
| `unknown draft` | `apply card`, `apply voucher`, `confirm zero bill`, `end draft` and 11 more |
| `unknown outlet` | `record refund`, `record terminal check`, `set failed payment limit`, `set minimum weight` and 3 more |
| `unknown station` | `record terminal check` |
| `void already sent` | `send void` |
| `void owed` | `start tender attempt` |
| `weight is locked` | `pick base`, `pick options`, `pick spice`, `remove bowl` and 3 more |
| `weight not locked` | `confirm zero bill`, `lift weight lock`, `start tender attempt` |
| `window not ended` | `abandon attempt` |
| `nothing collected` | `record refund`: the bill collected nothing (PR 331) |
| `unknown refund reason` | `record refund`: the reason is not on the refund reason list (PR 331) |
| `unknown line` | `record refund`: a line picked is not on the bill (PR 331) |
| `line named twice` | `record refund` (PR 331) |
| `line already refunded` | `record refund`: all of a line picked was refunded before (PR 331) |
| `part of a weighed bowl` | `record refund`: a weighed bowl goes back whole or not at all (PR 331) |
| `more than the line holds` | `record refund`: more than is left of a line was picked (PR 331) |
| `refund reason named twice` | `set refund reasons` (PR 331) |
| `rail not offered` | (PRs 331, 332) |
| `no settlement sent` | `record settlement answer`: no settlement was sent for that business day, or a later one was (PR 332) |
| `not the closed business day` | `send settlement`: the kiosk's business day is open, or the day named is not the one it closed (PR 332) |
| `settlement already answered` | `record settlement answer` (PR 332) |
| `settlement already sent` | `send settlement`: sent for this business day or a later one, a reopen included (PR 332) |

## Feature `business-day`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `apply business day order` | answers the manager's close or reopen | `business day closed`, `business day reopened`, `business day order ignored` |
| `close at reporting hour` | closes the day itself at the auto-close time | `business day closed` |
| `close business day` | closes the business day | `business day close ordered` |
| `ignore business day order` | records an order it cannot take: from no manager, or unreadable | `business day order ignored` |
| `open business day` | opens its business day | `business day opened` |
| `reopen business day` | reopens the closed business day | `business day reopen ordered` |

### Events

| Name | Meaning |
|---|---|
| `business day close ordered` | The manager closed the day |
| `business day closed` | The station stopped selling for the day |
| `business day opened` | The station opened its day |
| `business day order ignored` | The station did not apply the manager's order, and says why |
| `business day reopen ordered` | The manager reopened the day |
| `business day reopened` | The station sells again |

### Projections

| Name | Meaning |
|---|---|
| `business-day-answers` | looks at each of the station's days and its answers |
| `business-day-orders` | looks at the outlet's days and the manager's closes and reopens |
| `business-day-reporting-hours` | looks at each outlet's auto-close time as it changed |
| `open-business-day` | looks at the station's open day |

### Refusals

| Name | Refused by |
|---|---|
| `already closed` | `close business day` |
| `close style fixed` | `close business day`, `reopen business day` |
| `day still running` | `close at reporting hour`, `open business day` |
| `not closed` | `reopen business day` |
| `not the current day` | `close business day`, `reopen business day` |
| `not the open day` | `close at reporting hour` |
| `reason required` | `close business day`, `reopen business day`; older form of `reason needed` |
| `reason too long` | `close business day`, `reopen business day` |
| `unknown outlet` | `close business day`, `reopen business day` |

## Feature `token-pool`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `delete token` | deletes a buzzer or clip. **kept: on main it becomes retire token and restore token** | `token deleted` |
| `make tokens` | makes buzzers or clips for an outlet | `tokens made` |
| `print stickers` | draws the stickers of an outlet's live buzzers or clips for printing, among the numbers asked, as an A4 sheet or PNG files | `stickers printed` |

### Events

| Name | Meaning |
|---|---|
| `stickers printed` | Stickers of live buzzers or clips were drawn for printing (not proof paper came out) |
| `token deleted` | A buzzer or clip was deleted. **kept** |
| `token restored` | A buzzer or clip was back in use (before codes) |
| `token retired` | A buzzer or clip was retired (before codes) |
| `tokens added` | Buzzers or clips were added (before codes) |
| `tokens made` | Buzzers or clips were made |

### Projections

| Name | Meaning |
|---|---|
| `sticker-prints` | looks at every print of stickers at an outlet: runs asked, tokens drawn, side, output, who and when |
| `token-pool` | looks at each outlet's buzzers and clips |

### Refusals

| Name | Refused by |
|---|---|
| `no such token` | `delete token`; older form of `unknown token` |
| `not enough numbers` | `make tokens` |
| `nothing to print` | `print stickers` |
| `too many at once` | `make tokens` |
| `unknown outlet` | `delete token`, `make tokens`, `print stickers` |

## Feature `landlord-feed`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `end landlord sales feed` | stops reporting an outlet's sales to its mall after a last day | `landlord sales feed ended` |
| `set landlord` | sets a mall's terms: how its sales are reported, which payment goes in which column, and what counts as gross turnover | `landlord set` |
| `set landlord sales feed` | gives an outlet the machine id its mall issued, and the first day it reports | `landlord sales feed set` |

### Events

| Name | Meaning |
|---|---|
| `landlord sales feed ended` | The outlet stopped reporting its sales to the mall |
| `landlord sales feed set` | The outlet reports its sales to the mall |
| `landlord set` | The mall's terms were set |

### Projections

| Name | Meaning |
|---|---|
| `landlord-days` | looks at each outlet's days by hour, as the mall sees them |
| `landlord-sales-feeds` | looks at which outlets report to which mall, and under which machine id |
| `landlords` | looks at the malls the group reports to |

### Refusals

| Name | Refused by |
|---|---|
| `machine id not in the landlord's form` | `set landlord sales feed` |
| `machine id taken` | `set landlord sales feed` |
| `no feed` | `end landlord sales feed` |
| `reason required` | `end landlord sales feed`; older form of `reason needed` |
| `station not at outlet` | `set landlord sales feed` |
| `tender code missing` | `set landlord`; older form of `tender code needed` |
| `unknown landlord` | `set landlord`, `set landlord sales feed` |
| `unknown outlet` | `set landlord sales feed` |

## Feature `money-engine`

## Feature `reconciliation`

## Feature `ordering-site`

The takeaway and pickup order page (lane 12): a diner orders and pays on the web, and the paid order goes to the outlet's kitchen. A **diner** is whoever orders on the site, signed in as a member or not; the **host** is the diner who started the order; a **share** is the part of the order one payment covers (a personal order has one). The **payment rail** is the online payment provider behind the `online-payment` seam (Curlec today). A cloud whose online payment is **off** (`ONLINE_PAYMENT=off`, the adapter `off`) opens no checkout and takes no money: a diner's Pay records `share payment declined` with the reason `online payment off`, and the page says online payment isn't open yet.

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `start online draft` | starts a diner's order at an outlet, for pickup or delivery, as soon as possible or in a pickup slot | `online draft started` |
| `set diner lines` | replaces a diner's bowls, drinks and snacks with the list given | `diner lines set` |
| `end online draft` | the host ends the order unpaid | `online draft ended` |
| `start share payment` | prices the order once, fixes its share and starts paying it | `online draft locked`, `share payment started` |
| `return from checkout` | the diner's page came back from the checkout, so the cloud asks the payment rail where the payment stands | `returned from checkout` |
| `tap sold-out menu item` | notes that a diner tapped an item marked sold out | `sold-out menu item tapped` |
| `record checkout opened` | records that the payment rail opened the checkout for a share payment | `checkout opened` |
| `record payment answer` | records what the payment rail said about a share payment: held, failed, taken or given back | `share payment held`, `share payment declined`, `share payment captured`, `share payment released`, `online bill issued`, `online order sent to kitchen` |
| `advance online drafts` | every minute, ends the orders nobody touched for 3 hours and those whose pay window ran out | `online draft ended` |
| `set ordering site settings` | sets an outlet's ordering site settings as a whole: open, pickup, delivery, group orders, windows, cut-off and pickup slots | `ordering site settings set` |
| `set ordering site money settings` | sets an outlet's delivery fee, minimum and area and the minimum share, owner only | `ordering site money settings set` |
| `set delivery target` | sets an outlet's delivery target, from the kitchen settings: the minutes from payment to ready of a delivery order paid as soon as possible, its ready time and its KDS deadline | `delivery target set` |
| `mark online order collected` | staff handed a paid pickup order to its diner | `order collected` |

### Events

| Name | Meaning |
|---|---|
| `online draft started` | A diner started an order on the ordering site |
| `diner lines set` | A diner's bowls, drinks and snacks as they now stand |
| `online draft locked` | The order was priced once and its shares fixed |
| `share payment started` | A diner started paying a share |
| `checkout opened` | The payment rail opened the checkout for a share payment |
| `returned from checkout` | The diner's page came back from the checkout |
| `share payment held` | The payment rail holds the money, not yet taken |
| `share payment declined` | A share payment failed, so the share is owed again |
| `share payment captured` | The payment rail took the held money |
| `share payment released` | The payment rail gave held money back |
| `online draft ended` | An online order ended unpaid |
| `online bill issued` | An online order was paid and its bill issued, with a receipt number and a W call number |
| `online order sent to kitchen` | A paid online order went to its outlet's kitchen display |
| `order collected` | A paid order was handed to its diner |
| `sold-out menu item tapped` | A diner wanted an item that was sold out |
| `ordering site settings set` | An outlet's ordering site settings as they now stand |
| `ordering site money settings set` | An outlet's ordering site money settings as they now stand |
| `delivery target set` | An outlet's delivery target from now on, and the one it replaced |

### Projections

| Name | Meaning |
|---|---|
| `automatic-offer-terms` | looks at the group's live automatic offers, each with its whole terms, that an online order is priced with |
| `diner-view` | looks at a diner's own order: lines, state, share, payment and call number |
| `online-draft-payments` | looks at what an online order owes and what paid it |
| `online-orders` | looks at each outlet's online orders and their payments, read by staff |
| `online-receipt-counters` | looks at each outlet's online bill numbers today |
| `open-online-drafts` | looks at the online orders not yet paid, so the clock can end them |
| `ordering-site-settings` | public: looks at each outlet's ordering site settings and money settings |
| `payment-rail-refs` | looks up a share payment by the payment rail's reference, so a webhook reaches it |
| `pickup-slots` | public: looks at how many paid orders each pickup slot holds, so the site shows which are full |
| `share-payments` | looks up the online order a share payment is for |

### Webhooks

| Name | Meaning |
|---|---|
| `online-payment` | hears the payment rail's webhook at `/webhooks/online-payment/<adapter>`: finds the share payment by the rail's reference and records what the rail says as `record payment answer`, issued as `system:online-payment` |

### Records

| Name | Meaning |
|---|---|
| `diner details` | a diner's name and phone for an order, kept outside the event log and cleared 30 days after its last change |

### Refusals

| Name | Refused by |
|---|---|
| `bowl under minimum weight` | `start share payment`; same reason as the kiosk's |
| `choice not allowed` | `set diner lines`, `start share payment` |
| `delivery not set up` | `set ordering site settings`: delivery is on but the money settings hold no area, fee or minimum |
| `draft locked` | `set diner lines`: the order was priced and is being paid |
| `not on the ordering site` | `set diner lines`, `start share payment` |
| `not paid yet` | `mark online order collected` |
| `not sold out` | `tap sold-out menu item` |
| `not the host` | `end online draft` |
| `nothing on the order` | `start share payment` |
| `online draft ended` | `set diner lines`, `end online draft`, `start share payment`, `tap sold-out menu item` |
| `ordering closed` | `start online draft`, `start share payment`: the site is off, past its cut-off or outside trading hours |
| `outlet not taking delivery` | `start online draft` |
| `outlet not taking pickup` | `start online draft` |
| `payment in flight` | `end online draft`, `start share payment`: a payment is already going |
| `pickup slot full` | `start online draft`, `start share payment`: the pickup slot holds its most orders |
| `pickup slot not offered` | `start online draft`: the outlet does not offer that pickup slot |
| `share not owed` | `start share payment` |
| `sold out` | `set diner lines`, `start share payment` |
| `stale lines` | `set diner lines`: an older revision of the diner's lines |
| `total changed` | `start share payment`: the total moved from the one the diner saw |
| `unknown diner` | `set diner lines`, `end online draft`, `start share payment`, `return from checkout`, `tap sold-out menu item` |
| `unknown online order` | `mark online order collected` |
| `unknown outlet` | `start online draft`, `set ordering site settings`, `set ordering site money settings`, `set delivery target` |
| `unknown payment` | `return from checkout`, `record checkout opened`, `record payment answer` |
