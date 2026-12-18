# WMS

Stock: stock items (the SKU) with base units and pack sizes, stock locations (warehouses and outlets' stock), suppliers, and every stock movement. WMS stands alone and never imports POS, KDS or CRM.

## Terms

| Term | Meaning |
|---|---|
| stock item | See shared.md. In WMS names it is always `stock item`, never `item` |
| stock location | See shared.md |
| stock movement | One change to stock on hand at a stock location: an opening balance, a supplier delivery, a transfer, waste, a count, a correction |
| opening balance | A stock location's starting stock, recorded once |
| supplier delivery | Stock a supplier brings to a stock location, with its supplier document. Never just delivery (shared.md) |
| supplier document | The paper that comes with a supplier delivery: a delivery order (DO) or a supplier invoice |
| stock on hand | What a stock location holds now, in base units, and its value |
| lot | A batch of a lot-tracked stock item, with its expiry |
| transfer | Stock sent from one stock location and received at another. Names say `send` and `sent`: CONTEXT keeps dispatch for the kitchen path and diner delivery. A transfer or outlet order taken back is `withdrawn`: CONTEXT keeps cancel for a void |
| outlet order | An outlet asking the warehouse for stock; a transfer fills it |
| purchase order | The group asking a supplier for stock (later, with the supplier portal) |
| recipe | See shared.md. What one sale of a menu item uses of stock items, per sale or per that many grams sold (`perGramsSold`, the menu item's net weight); a change applies from tomorrow or a later day, a plain calendar date. A stock-using option (a soup base, an add-on) is a menu item with its own recipe |
| stock month | A calendar month at one stock location (`StockMonth`, `2026-12`, in shared.md), closed in order: its closing stock and stock in transit are fixed, and a movement dated in it is refused. WMS's own lock, never AutoCount's period lock |
| closing stock | A stock location's stock on a stock month's last day, per item in base units and sen at weighted average cost |
| costing method | How the group values its stock: `weighted average` (per item per location) is the only one offered until the accountant answers Q-WMS-6, and the one in use until the owner sets another |
| ledger accounts | A legal entity's AutoCount account codes for stock, purchases, waste and stock lost in transit, which its month-end pack posts to |
| month-end pack | One closed stock month at one stock location, as one file for AutoCount's Excel import: a purchase invoice per supplier that delivered, under its AutoCount source id, and the stock journal, with a summary that states the closed stock month and when the file was made (download `month-end-pack`) |
| movements export | Every stock movement of one stock month at one stock location as a file, one row per line, quantity in the base unit and cost in sen, signed in or out, joinable with sales by outlet, day and item (download `movements-export`) |
| stock value | The value in ringgit of the stock at a location, in transit and in total, by the costing method; a position below zero is shown flagged, never hidden |
| outlet sales | One outlet's sales for one day, per menu item, in grams or a count: paid bills only, voids and refunds out (journey `wms.sold-quantities`); from our own POS, refunds stay in, as a refund moves no stock. One stock movement at the outlet's stock location, taken by the recipes in force that day; a day recorded again replaces the last record (`replaces`) and gives its stock back (`givenBack`) |
| source system | The outside POS a day's sales came from (`sourceSystem`: `feedme` or `storehub`; none for our own POS). Its lines find their menu item by the id that POS gives it, the menu item's source id |
| last average from | Per stock item at a stock location, the quantity and value it last held above zero (`lastAverageFrom` on `stock-on-hand`): the last known weighted average, which sales past stock on hand are costed at |
| unlinked | An outside item sold under a source id no menu item holds yet: kept with its name and quantity, using no stock until it is linked (`unlinked`). Never unmatched, which F07 keeps for settlements |
| map point | Where a stock location is on the map (`mapPoint`, latitude and longitude on the `stock-locations` row), set by a manager standing there. Its stock phone's records are measured from it; a location with none is never checked. Never "point", which CRM keeps for loyalty points |
| GPS reading | Where a stock phone read itself to be when it recorded (`gpsReading` on the command: latitude, longitude, accuracy, when read). The cloud keeps only its distance from the map point, never the latitude and longitude, so no event places a member of staff. Never "position", which WMS keeps for stock on hand |
| location check | The owner's setting for stock phone records made away from their stock location (`whenAway`): `flag` (kept and counted, the default, at 300 m) or `refuse`, with the distance allowed (`withinMetres`, 50 m to 5,000 m). Away is the distance less the reading's accuracy beyond it |

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `wms`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `add outlet stock location` | adds an outlet's stock location | `stock location added` |
| `add stock item` | adds a stock item | `stock item added` |
| `add supplier` | adds a supplier | `supplier added` |
| `change stock item` | changes a stock item | `stock item changed` |
| `change stock location` | changes a stock location's name or address | `stock location changed` |
| `change supplier` | changes a supplier | `supplier changed` |
| `end stock item` | takes a stock item off the list | `stock item ended` |
| `end stock location` | stops using a stock location | `stock location ended` |
| `end supplier` | stops using a supplier | `supplier ended` |
| `import stock lists` | imports stock items and suppliers from a file | `stock item added`, `stock item changed`, `supplier added`, `supplier changed`, `stock lists imported` |
| `set stock categories` | sets the list of stock categories | `stock categories set` |
| `record opening balance` | records a stock location's starting stock (PR 515) | `opening balance recorded` |
| `record supplier delivery` | records a supplier's delivery (PR 515) | `supplier delivery recorded` |
| `add warehouse` | adds a warehouse, with the legal entity that owns its stock (PR 532) | `stock location added` |
| `place outlet order` | asks the warehouse for stock for an outlet (lane 7, outlet orders and transfers) | `outlet order placed` |
| `withdraw outlet order` | takes back an outlet order before stock is sent for it (lane 7, outlet orders and transfers) | `outlet order withdrawn` |
| `send transfer` | sends stock from one stock location to another (lane 7, outlet orders and transfers) | `transfer sent` |
| `withdraw transfer` | takes back a transfer before it is received (lane 7, outlet orders and transfers) | `transfer withdrawn` |
| `receive transfer` | takes in a transfer at the stock location it was sent to (lane 7, outlet orders and transfers) | `transfer received` |
| `set recipe` | sets what one sale of a menu item uses of stock items, per sale or per grams sold, from tomorrow or a later day (lane 7, recipes) | `recipe set` |
| `end recipe` | stops counting a menu item by its recipe, from tomorrow (lane 7, recipes) | `recipe ended` |
| `close stock month` | closes a stock location's stock month, fixing its closing stock and the stock it sent still in transit (lane 7, stock month) | `stock month closed` |
| `resolve transfer difference` | names how the difference on one line of a received transfer came about (wms.md 4.3), with a reason; lost in transit, did arrive and receiving mistake take effect at once, never left and sender sent more await agreement (lane 7, transfer differences) | `transfer difference resolved`, `transfer difference named` |
| `agree transfer difference` | agrees to the outcome named for a transfer difference that changes the sender's stock, which then takes effect (lane 7, transfer differences) | `transfer difference resolved` |
| `set waste reasons` | sets the reasons staff can give for waste, a setting with a starting list (wms.md 4.4, R-007) (lane 7, waste) | `waste reasons set` |
| `record waste` | records stock thrown away at a stock location, one item, its quantity and one reason; stock on hand goes down at its cost (wms.md 4.4) (lane 7, waste) | `waste recorded` |
| `sign off waste` | a manager of the stock location signs off one waste record after looking at its photos on the scale, as logged or with the quantity it should have said and why, the original kept (waste on the stock phone); it names the record's revision the manager looked at, and waste changed since is refused (waste review, 640-1) | `waste signed off`, `stock movement corrected` |
| `record waste filing` | the file-waste process notes whether a waste record's folder (its photos and entry.json, docs/waste-folders.md) was written, or why not (waste on the stock phone) | `waste filing recorded` |
| `set count scopes` | sets the group's count scopes, a setting: each covers every item, some stock categories or a named list of items; until set, the one scope is every item (wms.md 4.5) (lane 7, counts) | `count scopes set` |
| `start count` | starts a count at a stock location for a count scope; its count sheet is the scope's items in shelf order, fixed when it starts (lane 7, counts) | `count started` |
| `key counted quantities` | keys what was counted of items on an open count's sheet; keying again replaces the figure (lane 7, counts) | `counted quantities keyed` |
| `finish count` | finishes a count: what was counted becomes the stock on hand, and each difference from what was expected is kept (lane 7, counts) | `count finished` |
| `withdraw count` | withdraws an open count with a reason; it changes nothing (lane 7, counts) | `count withdrawn` |
| `correct stock movement` | corrects an opening balance, a supplier delivery or waste keyed wrong, with a reason and each line's quantity (and cost on stock in) as it should be; the original stays readable and stock on hand follows; it lands in the open stock month (lane 7, corrections); waste a manager had signed off waits on a sign-off again (waste review round 6) | `stock movement corrected`, `waste sign-off reopened` |
| `set costing method` | sets how the group values its stock (lane 9, accounts) | `costing method set` |
| `set ledger accounts` | sets a legal entity's account codes for the month-end pack (lane 9, accounts) | `ledger accounts set` |
| `import outlet sales` | imports one day's sales at an outlet's stock location from FeedMe or StoreHub, by each item's id there (lane 8, sales in) | `outlet sales recorded` |
| `record outlet sales` | records one day's sales at an outlet from our own POS, by menu item (lane 8, sales in) | `outlet sales recorded` |
| `set stock location map point` | sets or clears where a stock location is on the map, for its stock phone's location check (lane 10) | `stock location map point set` |
| `set stock station location check` | the owner sets whether a stock phone record made away from its stock location is flagged or refused, and the distance allowed (lane 10) | `stock station location check set` |

### Events

| Name | Meaning |
|---|---|
| `stock categories set` | The stock categories were set |
| `stock item added` | A stock item was added |
| `stock item changed` | A stock item changed |
| `stock item ended` | A stock item was taken off the list |
| `stock lists imported` | Stock items and suppliers were imported from a file |
| `stock location added` | A stock location was added |
| `stock location changed` | A stock location's name or address changed |
| `stock location ended` | A stock location is no longer used |
| `supplier added` | A supplier was added |
| `supplier changed` | A supplier changed |
| `supplier ended` | A supplier is no longer used |
| `opening balance recorded` | A stock location's opening balance was recorded (PR 515) |
| `supplier delivery recorded` | A supplier's delivery was recorded (PR 515) |
| `outlet order placed` | An outlet asked the warehouse for stock (lane 7, outlet orders and transfers) |
| `outlet order withdrawn` | An outlet order was taken back (lane 7, outlet orders and transfers) |
| `transfer sent` | Stock left one stock location for another (lane 7, outlet orders and transfers) |
| `transfer withdrawn` | A transfer was taken back before it was received (lane 7, outlet orders and transfers) |
| `transfer received` | A transfer was taken in where it was sent (lane 7, outlet orders and transfers) |
| `recipe set` | A menu item's recipe was set, from the day it starts on (`startsOn`) (lane 7, recipes) |
| `recipe ended` | A menu item's recipe ended; `stopsOn` is the first day its sales use no stock items (lane 7, recipes) |
| `stock month closed` | A stock location's stock month closed, with its closing stock and the stock it sent still in transit, in quantity and sen (lane 7, stock month) |
| `transfer difference named` | An outcome that changes the sender's stock (never left, sender sent more) was named for a transfer difference, with a reason; it awaits agreement and moves nothing yet (lane 7, transfer differences) |
| `transfer difference resolved` | A transfer difference was resolved: a movement at the location whose figures the outcome changes, on the day it changes them, up, down or none (lane 7, transfer differences) |
| `waste reasons set` | The reasons for waste were set (lane 7, waste) |
| `waste recorded` | Waste was recorded at a stock location: one item, its quantity, its reason and its cost (lane 7, waste) |
| `waste signed off` | A manager signed off a waste record, with the correction it made if any (`correctionId`) (waste on the stock phone) |
| `waste sign-off reopened` | A waste record a manager had signed off was corrected afterwards (`correctionId`), so its night waits on a sign-off again; the earlier sign-off stays in the record's `earlierSignOffs` (waste review round 6) |
| `waste filing recorded` | A waste record's folder was written with its photos, or the fault that kept it from being written: `photo missing`, `store failed`, `timed out` (waste on the stock phone) |
| `count scopes set` | The group's count scopes were set (lane 7, counts) |
| `count started` | A count started at a stock location for a count scope, with its sheet's items in shelf order (lane 7, counts) |
| `counted quantities keyed` | Counted quantities were keyed on an open count (lane 7, counts) |
| `count finished` | A count finished, as a movement: each item's expected and counted quantity, the difference and its value (lane 7, counts) |
| `count withdrawn` | An open count was withdrawn with a reason, changing nothing (lane 7, counts) |
| `stock movement corrected` | A stock movement keyed wrong was corrected, as a movement of its own: the movement it corrects and its kind, the reason, and each line as it was and now is, with the change and whether stock on hand moved (not where a count since stands) (lane 7, corrections) |
| `costing method set` | The group's costing method changed (lane 9, accounts) |
| `ledger accounts set` | A legal entity's account codes for the month-end pack changed (lane 9, accounts) |
| `outlet sales recorded` | One day's sales at an outlet were recorded as a stock movement: what sold, what was unlinked, and the stock the recipes in force that day used (`lines`), what was not on hand on each line (`shortBaseUnits`) (lane 8, sales in) |
| `stock location map point set` | A stock location's map point as it now stands (`mapPoint`, null for none) and what it was (lane 10) |
| `stock station location check set` | The location check as it now stands (`whenAway`, `withinMetres`) and what it was (lane 10) |
| `gps reading recorded` | Beside a stock phone's supplier delivery or transfer: its distance from the map point (`distanceMetres`), the reading's accuracy and when it was read, and whether it was away (`away`); never a latitude or longitude (lane 10) |

### Projections

| Name | Meaning |
|---|---|
| `autocount-source-ids` | looks up which stock item or supplier holds an id in AutoCount |
| `outlet-stock-locations` | looks up an outlet's stock location |
| `stock-categories` | looks at the stock categories and how many items each holds |
| `stock-item-codes` | looks up the stock item that holds an item code |
| `stock-items` | looks at the stock items |
| `stock-list-imports` | looks at the imports that landed |
| `stock-locations` | looks at the stock locations |
| `stock-names` | looks up who holds a name |
| `storentrack-source-ids` | looks up which stock item or supplier holds an id in Store N Track |
| `supplier-codes` | looks up the supplier that holds a supplier code |
| `suppliers` | looks at the suppliers |
| `stock-on-hand` | looks at the stock on hand and its value at each stock location (PR 515) |
| `stock-movements` | looks at every stock movement behind the stock on hand (PR 515) |
| `supplier-documents` | looks up the supplier delivery that holds a supplier's document (PR 515) |
| `moved-stock-items` | looks up which stock items have moved (PR 515) |
| `outlet-orders` | looks at each outlet order and where it stands (lane 7, outlet orders and transfers) |
| `transfers` | looks at each transfer and where it stands (lane 7, outlet orders and transfers) |
| `stock-in-transit` | looks at stock sent and not yet received (lane 7, outlet orders and transfers) |
| `menu-item-recipes` | looks at each menu item's recipe and the day each version starts on (`startsOn`) (lane 7, recipes) |
| `stock-months` | looks at each stock location's stock at each month end, and the last month closed there (lane 7, stock month) |
| `open-transfer-differences` | looks at the received transfers with a difference still to resolve, each line's difference, a shortfall's value and any outcome awaiting agreement (lane 7, transfer differences) |
| `waste-reasons` | looks up the reasons staff can give for waste (lane 7, waste) |
| `waste-records` | looks at the waste recorded at each stock location, newest first, with its reason and cost (lane 7, waste); also its quantity and cost as logged, its photos, corrections, sign-off, filing and event ids, and by day (waste on the stock phone); each earlier sign-off a later correction reopened, and query `photos` to find the record naming one photo, through which a manager reads it (waste review round 6); its `revision`, which a sign-off names (waste review, 640-1) |
| `waste-nights` | looks at each stock location's days with waste, newest first: how many records were logged and how many signed off, so a night waiting on a sign-off shows without searching (waste on the stock phone); whether the location trades live or as a test (`trading`), and a record reopened by a correction counts as waiting again (waste review round 6) |
| `count-scopes` | looks up the group's count scopes and the items on the list a sheet is drawn from (lane 7, counts) |
| `stock-counts` | looks at every count at each stock location, newest first, its state and its sheet: what was counted, expected and the difference (lane 7, counts) |
| `stock-movement-figures` | looks up each opening balance, supplier delivery and waste as it stands after its corrections: its lines as recorded and now, and the corrections that changed it (lane 7, corrections) |
| `costing-method` | looks at the group's costing method (lane 9, accounts) |
| `ledger-accounts` | looks at each legal entity's account codes for the month-end pack (lane 9, accounts) |
| `stock-item-costs` | looks at each stock location's movements of a month, line by line, signed in or out, for an item's cost over time (lane 9, accounts) |
| `stock-month-movements` | looks at every stock movement of each stock location's stock month, line by line, signed in or out, with who recorded it, for the movements export (download `movements-export`, wms.md 7.7) (lane 9, accounts) |
| `month-end-packs` | looks at what each stock location's stock month posts in its month-end pack: the opening balance, each supplier delivery by supplier and document, each transfer in or out, and once closed, its legal entity, closing stock, stock in transit and items below zero, frozen (lane 9, accounts) |
| `sold-quantities` | looks at each outlet's sales per day and the stock they used, one row per stock location and day (lane 8, sales in) |
| `unlinked-source-ids` | looks at the outside items sold that no menu item holds yet, with the last day and how many days each sold (lane 8, sales in) |
| `stock-station-location-check` | looks at the location check as last set, by whom and when; none means flag at 300 m (lane 10) |
| `gps-readings` | looks at each stock phone record's distance from its stock location and whether it was away, one row per movement (lane 10) |

### Refusals

| Name | Refused by |
|---|---|
| `base unit in use` | `change stock item` |
| `no stock categories` | `set stock categories` |
| `nothing to import` | `import stock lists` |
| `outlet has a stock location` | `add outlet stock location` |
| `pack named twice` | `add stock item`, `change stock item` |
| `pack size of zero` | `add stock item`, `change stock item` |
| `pack sizes needed for new unit` | `change stock item` |
| `rows refused` | `import stock lists` |
| `source id taken` | `add stock item`, `add supplier`, `change stock item`, `change supplier` |
| `stock category in use` | `set stock categories` |
| `stock category named twice` | `set stock categories` |
| `stock item code taken` | `add stock item` |
| `stock item ended` | `change stock item`, `end stock item` |
| `stock item id taken` | `add stock item` |
| `stock item name taken` | `add stock item`, `change stock item` |
| `stock location ended` | `change stock location`, `end stock location` |
| `stock location name taken` | `add outlet stock location`, `change stock location` |
| `supplier code taken` | `add supplier` |
| `supplier ended` | `change supplier`, `end supplier` |
| `supplier id taken` | `add supplier` |
| `supplier name taken` | `add supplier`, `change supplier` |
| `unknown outlet` | `add outlet stock location` |
| `unknown stock category` | `add stock item`, `change stock item` |
| `unknown stock item` | `change stock item`, `end stock item` |
| `unknown stock location` | `change stock location`, `end stock location` |
| `unknown supplier` | `change supplier`, `end supplier` |
| `weighed category holds other units` | `set stock categories` |
| `weighed category takes grams` | `add stock item`, `change stock item` |
| `opening balance already recorded` | (PR 515) |
| `document number already recorded` | (PR 515) |
| `stock already moved` | (PR 515) |
| `day in the future` | (PR 515) |
| `day before opening balance` | (PR 515) |
| `cost or pack on nothing taken in` | (PR 515) |
| `lot and expiry needed` | (PR 515) |
| `lot and expiry not kept` | (PR 515) |
| `quantity of zero` | (PR 515) |
| `supplier document needed` | (PR 515) |
| `unit price does not match cost` | (PR 515) |
| `unknown pack` | (PR 515) |
| `unknown legal entity` | (PR 532) |
| `same stock location` | (lane 7, outlet orders and transfers) |
| `more than on hand` | (lane 7, outlet orders and transfers) |
| `unknown outlet order` | (lane 7, outlet orders and transfers) |
| `outlet order already sent` | (lane 7, outlet orders and transfers) |
| `outlet order withdrawn` | (lane 7, outlet orders and transfers) |
| `unknown transfer` | (lane 7, outlet orders and transfers) |
| `transfer already received` | (lane 7, outlet orders and transfers) |
| `transfer withdrawn` | (lane 7, outlet orders and transfers) |
| `not the receiving stock location` | (lane 7, outlet orders and transfers) |
| `another stock location` | (lane 10, a stock station records only at the stock location it is bound to) |
| `not an outlet's stock location` | (lane 7, outlet orders and transfers) |
| `no legal entity` | (lane 7, every stock movement) |
| `outlet order between other stock locations` | (lane 7, outlet orders and transfers) |
| `stock item not on that order line` | (lane 7, outlet orders and transfers) |
| `not a line of the transfer` | (lane 7, outlet orders and transfers) |
| `unknown menu item` | (lane 7, recipes) |
| `menu item ended` | (lane 7, recipes) |
| `recipe starts before tomorrow` | (lane 7, recipes) |
| `stock item named twice` | (lane 7, recipes) |
| `no recipe` | (lane 7, recipes) |
| `stock month closed` | (lane 7, stock month: every movement dated in a closed month) |
| `stock month not over` | (lane 7, stock month) |
| `stock month already closed` | (lane 7, stock month) |
| `earlier stock month open` | (lane 7, stock month) |
| `no transfer difference on the line` | (lane 7, transfer differences) |
| `transfer difference already resolved` | (lane 7, transfer differences) |
| `transfer difference awaits agreement` | (lane 7, transfer differences) |
| `outcome does not fit the transfer difference` | (lane 7, transfer differences) |
| `no transfer difference awaiting agreement` | (lane 7, transfer differences) |
| `no waste reasons` | (lane 7, waste) |
| `waste reason named twice` | (lane 7, waste) |
| `waste reason in use` | (lane 7, waste) |
| `unknown waste reason` | (lane 7, waste) |
| `unknown waste` | a waste record the stock location does not have (waste on the stock phone) |
| `waste signed off already` | (waste on the stock phone) |
| `waste changed since reviewed` | a sign-off named an older revision of the waste record than it is at now, so the manager looked at waste that has changed since: a form left open, or sent twice; the detail gives the revision it is at now (waste review, 640-1) |
| `no count scopes` | (lane 7, counts) |
| `count scope named twice` | (lane 7, counts) |
| `unknown count scope` | (lane 7, counts) |
| `count already open` | (lane 7, counts) |
| `no items to count` | (lane 7, counts) |
| `unknown count` | (lane 7, counts) |
| `count withdrawn` | (lane 7, counts) |
| `count already finished` | (lane 7, counts) |
| `not on the count sheet` | (lane 7, counts) |
| `items not counted` | (lane 7, counts) |
| `unknown stock movement` | (lane 7, corrections) |
| `stock movement cannot be corrected` | (lane 7, corrections) |
| `not a line of the stock movement` | (lane 7, corrections) |
| `correction changes nothing` | (lane 7, corrections) |
| `costing method not offered` | `set costing method` |
| `stock month open` | download `month-end-pack` (lane 9, accounts: the stock month is not closed) |
| `no ledger accounts` | download `month-end-pack` (lane 9, accounts: the legal entity has no account codes set) |
| `supplier has no AutoCount source id` | download `month-end-pack` (lane 9, accounts: names each supplier that delivered in the stock month without one) |
| `outlet sales unchanged` | `import outlet sales`, `record outlet sales` (lane 8: the day already holds these very sales) |
| `outlet has no stock location` | `record outlet sales` (lane 8) |
| `outlet sales from another source` | `import outlet sales`, `record outlet sales` (lane 8: the day's sales already came from another source system, or from our own POS) |
| `distance out of range` | `set stock station location check` (lane 10: under 50 m or over 5,000 m) |
| `no gps reading` | `record supplier delivery`, `send transfer`, `receive transfer` (lane 10: under `refuse`, a stock phone with no reading at a location with a map point) |
| `away from stock location` | `record supplier delivery`, `send transfer`, `receive transfer` (lane 10: under `refuse`, a stock phone reading farther than allowed) |

## Feature `procurement`

Buying stock from suppliers: purchase orders raised at a warehouse, signed off where the owner asks for it, sent to the supplier, answered by the supplier on the supplier portal, and closed (fnb-pos docs/spec/procurement.md). Outlets order only through the warehouse, so a purchase order is raised only at a warehouse. Names say `sign off`, `withdraw` and `agree`: CONTEXT keeps approval for a manager override, cancel for a void and accept for a ticket started.

### Commands

| Name | Meaning |
|---|---|
| `raise purchase order` | a manager asks a supplier for stock at a warehouse they hold: the wanted-by day and the lines, each a stock item, a quantity in its base unit (or packs) and a cost in sen |
| `change purchase order` | a manager changes an order before any of it has arrived, its lines given whole; a sign-off it had is cleared and a sent order waits on the supplier's answer again |
| `sign off purchase order` | an owner or operations manager lets an order above the sign-off amount go to the supplier |
| `send purchase order` | the order goes to the supplier, on the supplier portal or outside it (`way`) |
| `confirm purchase order` | the supplier, or staff for them, says the order will come as asked |
| `propose purchase order change` | the supplier, or staff for them, offers another day or other quantities; the group agrees or turns it down |
| `agree proposed change` | a manager takes the supplier's proposed change, which becomes the order |
| `turn down proposed change` | a manager refuses the supplier's proposed change, with a reason; the order stands as sent |
| `withdraw purchase order` | a manager takes back an order nothing has arrived against, with a reason; the supplier is told. Never cancel (CONTEXT keeps it for a void) |
| `close purchase order` | a manager ends an order that will not arrive in full, with a reason; what arrived stands |
| `add supplier contact` | an owner or operations manager adds a person at a supplier who signs in to the supplier portal: name, email and, if given, WhatsApp number; an invitation goes to the email |
| `remove supplier contact` | an owner or operations manager removes a contact: their details are erased and the portal stops opening for them at once |
| `reveal supplier contact` | an owner or operations manager sees one contact's email and WhatsApp number; the list shows only their name |
| `record supplier invitation delivery` | the system reports whether a new contact's invitation went out |
| `start supplier sign-in` | a contact types their email on the portal's sign-in page and a sign-in link goes to it, good once for 15 minutes; the answer is the same for an email that is no contact's |
| `record supplier sign-in delivery` | the system reports whether a sign-in link went out, keeping only a hash of its token |
| `sign in supplier` | a contact opens their sign-in link and the portal opens on that browser for 30 days, ending any earlier browser |
| `set supplier notice settings` | an owner or operations manager sets, for each message to a supplier's contacts, email, WhatsApp, both or neither; WhatsApp only on the messages that ask the supplier to act |
| `address supplier notice` | the notify-supplier-contacts process names one message about an order for one contact by one channel, so the send-supplier-notice process sends and reports each on its own (system only) |
| `record supplier notice` | the send-supplier-notice process reports one message about an order to one contact by one channel, sent or why not; notify-supplier-contacts reports a supplier with no contact, or a naming that timed out (system only) |
| `set purchase order settings` | the owner's choices for orders: the amount above which an order needs a sign-off (none: never), whether the supplier sees prices, and after how many hours an unanswered order reminds them |

### Events

| Name | Meaning |
|---|---|
| `purchase order raised` | an order was raised, with its number, warehouse (its name and address as they stood), supplier, wanted-by day and lines (each item's code and name as they stood) |
| `purchase order changed` | an order's day and lines were replaced |
| `purchase order signed off` | an order above the sign-off amount was let go |
| `purchase order sent` | an order went to its supplier, and how, and whether the portal shows that supplier its prices |
| `purchase order confirmed` | the supplier said it will come as asked |
| `purchase order change proposed` | the supplier offered another day or other quantities |
| `proposed change agreed` | the group took the supplier's change; carries the order's lines as they now stand |
| `proposed change turned down` | the group refused the supplier's change, with a reason |
| `purchase order withdrawn` | an order was taken back before anything arrived |
| `purchase order closed` | an order was ended short |
| `purchase order settings set` | the owner's order settings changed |
| `supplier contact added` | a person at a supplier became a portal contact (ids only) |
| `supplier contact removed` | a contact was removed and their details erased |
| `supplier contact revealed` | an owner or operations manager saw a contact's email and number (ids only; who and when are the envelope) |
| `supplier invitation sent` | a new contact's invitation went to their email |
| `supplier invitation not sent` | a new contact's invitation did not go out, and why |
| `supplier sign-in requested` | a contact's email asked for a sign-in link |
| `supplier sign-in sent` | a sign-in link went out |
| `supplier sign-in not sent` | a sign-in link did not go out, and why |
| `supplier signed in` | a contact opened their link and the portal opened on that browser |
| `supplier notice settings set` | the owner set how each message to a supplier's contacts goes |
| `supplier notice addressed` | a message about an order is to go to one contact by one channel; its id keys the one send and report that follow (ids only) |
| `supplier notice sent` | a message about an order went to a contact by email or WhatsApp, holding only the order's number and a link (ids only) |
| `supplier notice not sent` | a message about an order did not go out, and why; with no contact named, the supplier had none or the send timed out |

### Projections

| Name | Meaning |
|---|---|
| `purchase-orders` | the group's purchase orders, each with its state, lines, total in sen, any proposed change and who raised it; a warehouse manager sees their own warehouses' |
| `purchase-order-arrivals` | what has arrived against each order, per line in base units, from supplier deliveries recorded in stock that name the order and match it (its warehouse, supplier and series, while it is open); how many named it and did not match |
| `purchase-order-numbers` | the last order number given in each series, live and test, so the next one follows it (`PO-000001`; a test warehouse's orders are numbered apart) |
| `purchase-order-settings` | the owner's order settings |
| `supplier-contacts` | every supplier contact, removed ones kept: the supplier, when added, when last signed in |
| `supplier-contact-counts` | how many contacts each supplier has on the portal now; an order goes on the portal only to a supplier with one |
| `supplier-purchase-orders` | the orders a supplier sees on the portal: only those sent to it there, read by its own contacts alone, with no staff ids and with prices only where the group showed them |
| `supplier-notice-settings` | how each message to a supplier's contacts goes, as the owner last set it; no row means the defaults |
| `supplier-notices` | every message about an order to a supplier's contacts: the order, the message, the contact and channel, when, and whether it went or why not; staff see the contact's name, never their email or number |

### Records

| Name | Meaning |
|---|---|
| `supplier contact` | a person at a supplier who signs in to the portal, and their name, email and WhatsApp number |
| `supplier sign-in` | one email's sign-in link: the contact, when it was sent and used, and the hash of its token |
| `supplier pass` | the hash of the pass a contact's browser holds, and when it stops opening the portal |

### Refusals

| Name | Meaning |
|---|---|
| `unknown stock location` | `raise purchase order` (no such stock location) |
| `not a warehouse` | `raise purchase order` (outlets order only through the warehouse) |
| `unknown supplier` | `raise purchase order`, `add supplier contact` |
| `supplier ended` | `raise purchase order`, `add supplier contact` (the supplier is no longer used) |
| `stock location ended` | `raise purchase order` (the warehouse is no longer used) |
| `unknown stock item` | `raise purchase order`, `change purchase order` |
| `stock item ended` | `raise purchase order`, `change purchase order` (the item is no longer used) |
| `quantity of zero` | `raise purchase order`, `change purchase order` |
| `unknown pack` | `raise purchase order`, `change purchase order` (a pack the stock item does not have) |
| `day in the past` | `raise purchase order`, `change purchase order` (the wanted-by day is before today) |
| `unknown purchase order` | every order command but `raise purchase order`; also another supplier's order answering a contact |
| `purchase order withdrawn` | the order was taken back |
| `purchase order closed` | the order was ended |
| `delivery already recorded` | `change purchase order`, `withdraw purchase order` (stock has arrived against it) |
| `not a line of the purchase order` | `change purchase order`, `propose purchase order change` (a line number the order does not have) |
| `purchase order already signed off` | `sign off purchase order` |
| `purchase order already sent` | `sign off purchase order`, `send purchase order` |
| `sign-off not needed` | `sign off purchase order` (the order is not above the sign-off amount) |
| `sign-off needed` | `send purchase order` (above the sign-off amount and not yet signed off); `change purchase order` and `agree proposed change` on a sent order (the new total is above the sign-off amount and more than the order was sent or signed off at) |
| `test order on the portal` | `send purchase order` on the portal, for an order of a test warehouse: no real supplier is sent a test order |
| `no supplier contact` | `send purchase order` on the portal, to a supplier with no one to sign in |
| `purchase order not sent` | `confirm purchase order`, `propose purchase order change`, `close purchase order` |
| `purchase order already confirmed` | `confirm purchase order` |
| `proposed change waiting` | `confirm purchase order`, `propose purchase order change`, `change purchase order` (the group has not answered the last proposed change; a staff change never drops it unanswered) |
| `proposal changes nothing` | `propose purchase order change` (the same day and quantities as the order) |
| `line cost past the limit` | `propose purchase order change` keyed by a manager, `agree proposed change` (a line's cost, scaled to the proposed quantity, would pass the most a line may cost; a supplier's own proposal is not refused for it, so the answer tells a supplier nothing of a cost it cannot see) |
| `proposal leaves no line` | `propose purchase order change` (every line at zero: the supplier is turning the order down, which is answered outside the portal) |
| `no proposed change` | `agree proposed change`, `turn down proposed change` |
| `already a supplier contact` | `add supplier contact` (the email is already a contact of the group) |
| `unknown supplier contact` | `remove supplier contact`, `reveal supplier contact` (a contact the group does not have or has removed) |
| `unknown challenge` | `record supplier sign-in delivery` (the sign-in was swept or erased before the link went out) |
| `sign-in link not valid` | `sign in supplier` (a link unknown, used, older than 15 minutes, with a wrong token, or whose contact was removed, answered alike) |

## Feature `suite-sales`

Runs only in the whole suite edition: carries our own POS's sales into WMS each time a station closes its business day (lane 8, the suite bridge). WMS alone never sees it.

### Projections

| Name | Meaning |
|---|---|
| `outlet-business-day-sales` | looks up what an outlet sold in one business day on our own POS, by menu item (`sold`); refunds move no stock, so they are not in it |
