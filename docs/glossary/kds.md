# KDS

The kitchen: KDS tickets on KDS displays, bumps, departments, priorities, paper fallback. A KDS ticket is the kitchen's view of an order (shared.md); never a kitchen order.

## Terms

| Term | Meaning |
|---|---|
| KDS ticket | See shared.md (`KdsTicketId`). Its lines are the bowls and drinks to make |
| bump | Marking a line or a whole KDS ticket done; `take back` undoes the last bump |
| recall | Bringing a ready KDS ticket back to the screen |
| department | A part of the kitchen that makes some menu items (wok, soup, drinks) |
| KDS view | What one KDS display shows: which departments, which layout |
| outage | A KDS display down; its tickets go on paper until it ends |
| kitchen slip | The paper copy of a KDS ticket |
| kitchen pressure | How far behind the kitchen is; `under pressure` and `eased` |
| receipt counter | The whole-number count the kitchen shows to match a ticket to its receipt. Still typed `ReceiptNumber` in kitchen-display; lane 5 renames it `ReceiptCounter` |

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `kitchen-display`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `apply priority` | takes a manager's priority on an order | `kds ticket prioritised`, `kds ticket unprioritised` |
| `bump kds ticket` | marks every bowl, snack and drink of a ticket done and makes the order ready | `kds ticket started`, `line bumped`, `kds ticket ready` |
| `bump line` | marks a bowl, a snack or a drink done | `kds ticket started`, `line bumped`, `kds ticket ready` |
| `close kitchen alert` | settles an item the kitchen can't make: swapped or refunded | `kitchen alert closed` |
| `close restored kds ticket` | clears a restored ticket as already served | `kds ticket ready` |
| `end kds outage` | hears from the KDS again and stops printing slips | `kds outage ended` |
| `end unfinished kds ticket` | ends a ticket still open from a day that has ended, as not served | `kds ticket left unfinished` |
| `hand order to paper` | prints a paper kitchen slip, the KDS being gone | `kds outage started`, `order handled on paper` |
| `mark item not coming` | marks a bowl, snack or drink it can't make, with why | `kds ticket started`, `line bumped`, `kds item not coming`, `kds ticket ready` |
| `move kds ticket to paper` | counts a paper order, never as live work | `kds ticket handled on paper` |
| `prioritise order` | puts an order at the front of the kitchen queue | `order prioritised` |
| `recall kds ticket` | brings a served ticket back | `kds ticket recalled` |
| `receive kds ticket` | puts a paid order on the board as a ticket | `kds ticket received` |
| `record kitchen pressure` | notes the kitchen coming under pressure, or easing | `kitchen under pressure`, `kitchen pressure eased` |
| `record kitchen slip not printed` | notes a paper kitchen slip it could not print, for staff to write by hand | `kitchen slip not printed` |
| `record kitchen slip printed` | notes a paper kitchen slip printed | `kitchen slip printed` |
| `record station link` | notes a kiosk gone silent, or heard again | `station link lost`, `station link back` |
| `send order to kitchen` | sends a paid order to the kitchen | `order sent to kitchen` |
| `set item cooking` | names the department that makes an item, and its cook time | `item cooking set` |
| `set kds view` | assigns a KDS its view: the whole order or one department | `kds view set` |
| `set kitchen department` | adds or changes a kitchen department and its cooks | `kitchen department set` |
| `set kitchen settings` | sets the kitchen's slow and late minutes, target times, pressure level, chime, language, clock, Ready strip time, paper slip wait and theme | `kitchen settings set` |
| `start kds ticket` | starts a ticket | `kds ticket started` |
| `take back bump` | takes back the last bowl, snack or drink marked done | `bump taken back` |
| `take kitchen setup` | takes the kitchen's departments, cooks and pressure rule | `kitchen setup taken` |
| `take peer bump` | takes a bowl, snack or drink another kitchen screen marked done | `kds ticket started`, `line bumped`, `kds ticket ready` |
| `take peer ready` | closes a ticket another kitchen screen made ready | `kds ticket ready` |
| `unprioritise order` | takes the priority off an order | `order unprioritised` |

### Events

| Name | Meaning |
|---|---|
| `bump taken back` | A bowl, a snack or a drink is open again |
| `item cooking set` | An item has its department and cook time |
| `kds item not coming` | The kitchen can't make an item |
| `kds outage ended` | The kiosk has the KDS again |
| `kds outage started` | The kiosk lost the KDS |
| `kds ticket handled on paper` | The order was worked from a paper slip |
| `kds ticket left unfinished` | A ticket from an ended day was not served |
| `kds ticket prioritised` | The order is at the front of the queue |
| `kds ticket ready` | The whole order is ready to buzz |
| `kds ticket recalled` | A served ticket is back on the board |
| `kds ticket received` | The order is on the KDS as a ticket |
| `kds ticket started` | The cook started the ticket |
| `kds ticket unprioritised` | The order is back in its place |
| `kds view set` | A KDS has its view |
| `kitchen alert closed` | An item the kitchen can't make was swapped or refunded |
| `kitchen department set` | A kitchen department was added or changed |
| `kitchen pressure eased` | The kitchen pressure eased |
| `kitchen settings set` | The outlet's kitchen settings changed |
| `kitchen setup taken` | The KDS queues by the new departments, cooks and pressure rule |
| `kitchen slip not printed` | A paper kitchen slip could not print |
| `kitchen slip printed` | A paper kitchen slip printed |
| `kitchen under pressure` | The kitchen is under pressure, and why |
| `line bumped` | A bowl, a snack or a drink is done |
| `order handled on paper` | The kiosk printed a paper kitchen slip |
| `order prioritised` | The manager put an order first |
| `order sent to kitchen` | A paid order went to the kitchen |
| `order unprioritised` | The manager took the priority off |
| `station link back` | The KDS hears from the kiosk again |
| `station link lost` | The KDS has not heard from a kiosk |

### Projections

| Name | Meaning |
|---|---|
| `item-cooking` | looks at each item's department and cook time |
| `kds-board` | looks at the KDS's board |
| `kds-kitchen-setup` | looks at the departments, cooks and pressure rule each KDS has to take |
| `kds-peer-work` | looks at the bumps and readies from other kitchen screens each KDS has still to take |
| `kds-priorities` | looks at the managers' priorities each KDS has still to take |
| `kds-pulse` | looks at how the kitchen is doing now |
| `kds-ticket` | looks at each ticket on the KDS |
| `kds-views` | looks at the view each KDS boots into |
| `kds-online-orders` | looks at the paid online orders each KDS has still to put on its board |
| `kitchen-alerts` | looks at the items the kitchen can't make, open or settled |
| `kitchen-departments` | looks at each outlet's kitchen departments |
| `kitchen-orders-business-day` | looks at each day's orders, paid, due and ready, for the busiest hours |
| `kitchen-path` | looks at the kiosk's path to the kitchen |
| `kitchen-pressure-business-day` | looks at each kitchen screen's day as green, yellow and red pressure |
| `kitchen-queue` | looks at the order the kitchen cooks in |
| `kitchen-settings` | looks at each outlet's kitchen settings |
| `kitchen-times-business-day` | looks at each business day's kitchen wait, queue and cook times per hour, with paper orders and the time kiosks were on paper apart |
| `order-priorities` | looks at each order a manager prioritised, with the reason, who and when |
| `orders-due` | looks at the paid orders a kiosk has still to send to the kitchen |
| `outlet-kds-views` | looks at each outlet's kitchen screens and which is the pass |
| `unattended-station-kitchen-alerts` | looks at the items the kitchen can't make, on the kiosk's staff screen |

### Refusals

| Name | Refused by |
|---|---|
| `alert closed` | `close kitchen alert` |
| `already done` | `bump line`, `mark item not coming`, `take peer bump` |
| `already prioritised` | `prioritise order` |
| `business day closed for recall` | `recall kds ticket` |
| `critical eased not below critical` | `set kitchen settings` |
| `critical not above pressure` | `set kitchen settings` |
| `eased not below pressure` | `set kitchen settings` |
| `link unchanged` | `record station link` |
| `name taken` | `set kitchen department` |
| `no bump to take back` | `take back bump` |
| `no department takes unnamed items` | `set kitchen department` |
| `no outage open` | `end kds outage` |
| `no slip due` | `record kitchen slip not printed`, `record kitchen slip printed` |
| `no such bowl or drink` | `bump line`, `mark item not coming`, `take peer bump`; older form |
| `not a kds of the outlet` | `set kds view` |
| `not prioritised` | `unprioritise order` |
| `note only with other` | `mark item not coming`, `prioritise order` |
| `note required` | `close kitchen alert`, `mark item not coming`, `prioritise order`; older form of `note needed` |
| `note too long` | `close kitchen alert`, `mark item not coming`, `prioritise order` |
| `order already sent` | `send order to kitchen` |
| `order already taken` | `hand order to paper` |
| `overdue not after warn` | `set kitchen settings` |
| `pressure held too short` | `record kitchen pressure` |
| `pressure unchanged` | `record kitchen pressure` |
| `settings unchanged` | `set kitchen settings` |
| `ticket already on paper` | `move kds ticket to paper` |
| `ticket already received` | `receive kds ticket` |
| `ticket already started` | `start kds ticket` |
| `ticket not open` | `apply priority`, `bump kds ticket`, `bump line`, `close restored kds ticket` and 6 more |
| `ticket not ready` | `recall kds ticket` |
| `ticket not restored` | `close restored kds ticket` |
| `too many departments` | `set kitchen department` |
| `unknown department` | `set item cooking`, `set kds view` |
| `unknown item` | `set item cooking`; means unknown menu item |
| `unknown order` | `hand order to paper`, `receive kds ticket`; means unknown KDS ticket's order |
| `unknown outlet` | `close kitchen alert`, `prioritise order`, `set item cooking`, `set kds view` and 3 more |
| `unknown ticket` | `bump kds ticket`, `bump line`, `close restored kds ticket`, `end unfinished kds ticket` and 6 more |

## Feature `incentives`

What a crew member earns on top of pay for their own shifts and for the team, from rules the group sets in the command center (staff app spec A8 to A11). Paid monthly through payroll; nothing here moves money.

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `close incentive month` | closes a month that is over and lists each crew member's total for payroll | `incentive month closed` |
| `record google review` | enters a Google review's stars for an outlet and the business day it was left | `google review recorded` |
| `score duty` | scores a crew member's shift on the individual rules, when they clock out, and again when a manager corrects the shift before the month closes | `duty scored` |
| `set incentive rules` | sets the rules, the monthly cap per crew member, the stars below which a review is bad and whether totals wait for a sign-off; applies from the next business day | `incentive rules set` |
| `settle team results` | scores the team rules for an outlet's business day when it closes: that day's on-time rate and the day before's reviews | `team results scored` |
| `sign off incentive month` | a manager approves a closed month's totals, when sign-off is on | `incentive month signed off` |

### Events

| Name | Meaning |
|---|---|
| `duty scored` | A shift's result on each individual rule and what it added to the wallet, never past the cap; a rescore after a correction replaces the earlier score |
| `google review recorded` | A Google review's stars were entered for an outlet and business day |
| `incentive month closed` | A month's totals are listed for payroll, final or waiting for sign-off |
| `incentive month signed off` | A manager approved a month's totals; they are final |
| `incentive rules set` | The incentive settings changed, from a business day on |
| `team results scored` | A crew member's share of a team rule's result for a business day, never past the cap |

### Projections

| Name | Meaning |
|---|---|
| `department-bumps` | looks at each ticket's deadline and when each department marked its lines done, per outlet and business day |
| `google-reviews` | looks at the Google reviews entered per outlet and business day |
| `incentive-days` | looks at who earned on each outlet's business day, what each shift earned, and which team measures are settled |
| `incentive-months` | looks at each month's totals per crew member and whether it is open, waiting for sign-off or final |
| `incentive-rules` | looks at each version of the incentive settings and the business day it applies from |
| `incentive-wallets` | looks at a crew member's incentive wallet for a month: what each shift and team result added |

### Refusals

| Name | Refused by |
|---|---|
| `attendance still open` | `score duty`; the crew member has not clocked out |
| `day not yet traded` | `record google review`; the business day is after the outlet's today |
| `duty already scored` | `score duty`; no correction since the last score |
| `incentive month already closed` | `close incentive month` |
| `incentive month already final` | `sign off incentive month` |
| `incentive month closed` | `score duty`; the shift's month is no longer open |
| `incentive month not closed` | `sign off incentive month` |
| `month not over` | `close incentive month`; its last day has not passed |
| `review already recorded` | `record google review` |
| `rule named twice` | `set incentive rules`; two rules share an id or a name |
| `target does not fit the measure` | `set incentive rules`; a review rule takes no target, the on-time rules need one |
| `unknown attendance` | `score duty` |
| `unknown outlet` | `record google review` |
| `wrong business day` | `score duty`; the date is not the shift's business day |
