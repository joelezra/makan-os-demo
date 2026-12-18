# Shared contract

Words and types more than one system uses. Each is defined once here; the
system files point at it. The types live in `@makan/contracts`
(`packages/contracts/src`). The meaning of each domain word is fnb-pos
`CONTEXT.md`'s; the avoided words in the last column are its list, with the
ones this codebase keeps tripping on.

## Organisation and places

| Term | In code | Meaning | Not |
|---|---|---|---|
| group | `GroupId` | The business that buys makan-os: every brand, legal entity, outlet and warehouse it runs | tenant, business, account, company |
| brand | `BrandId` | A name the group trades under (Kampong Mala) | restaurant, chain |
| legal entity | `LegalEntityId` | The registered company that owns an outlet's sales or a warehouse's stock, with its TIN | company, entity |
| tax identity snapshot | `TaxIdentitySnapshot`, envelope field `snapshot` | On every sale-path event: the legal entity's registered name (`legalEntityName`, **kept**; organisation calls it `registeredName`), SSM number (`ssmNumber`, `oldSsmNumber`), TIN, SST number (`sstRegistration`, **kept**: the number only, null unless registered that day), brand and outlet, as they stood on the sale's business day. A receipt prints from it | company details, legal snapshot |
| outlet | `OutletId` | A place that sells, with its stations | store, branch, site, restaurant |
| station | `StationId`, `STATION_KINDS` | A device a person works at, bound to one outlet, or to one stock location for a stock station. Kinds: unattended station (`unattended`), KDS display (`kds`), and the stock station (`stock`, lane 1) | terminal, device (the hardware), kiosk |
| unattended station | station kind `unattended` | The customer-operated station where a bowl is weighed, priced and paid. On screens and in the owner's words it may be called the kiosk; in names it is the unattended station | kiosk (in names), self-service station |
| stock station | station kind `stock` | A phone paired to one stock location that records stock there | stock phone (in names) |
| stock location | `StockLocationId` | Where stock is kept and counted: a warehouse, or an outlet's stock location | store, site, bin |
| warehouse | stock location place `warehouse` | A stock location with no outlet, owned by a legal entity | central kitchen, depot, store room |
| staff | `StaffId` | A person with a login and a role | user, employee (in names) |
| actor | `Actor` | Who issued a command: staff, a customer, a device, the system, an agent | user, principal |

## Time

| Term | In code | Meaning | Not |
|---|---|---|---|
| business day | `CalendarDate` named `businessDay` | An outlet's trading period, opened and closed, bounded by its reporting hour. Everything sold at an outlet belongs to one | trading day, business date, session |
| stock month | `StockMonth`, `2026-12` | A calendar month WMS closes stock in at a stock location, and accounts read closing stock for (lane 7) | period, accounting period (AutoCount's own lock) |
| warehouse day | `CalendarDate` named `day` | The plain calendar date a movement at a warehouse belongs to; a warehouse has no business day (decision D6) | business day (at a warehouse) |
| time of day | `TimeOfDay` | A wall-clock time at a place, 24-hour HH:MM, in that place's own time zone (an outlet's pickup slots from and until) | local time, clock time |
| reporting hour | `reportingHour` | The hour that ends an outlet's business day | cut-off, end of day |
| event time | `Instant` named `at` | When it happened | timestamp, created at |
| recorded time | `Instant` named `recordedAt` | When the cloud wrote it down | synced at, server time |

## Items and codes

| Term | In code | Meaning | Not |
|---|---|---|---|
| menu item | `MenuItemId` | What the menu sells, the PLU. Owned by the menu (lane 3's menu item list) | product, dish, SKU, item (alone, in a new name) |
| stock item | `StockItemId` | What WMS stocks, the SKU, with its base unit | product, ingredient (a menu item in the ingredient section), material, SKU (in names), item (alone, in a new name) |
| item code | `ItemCode`, `foldKey` | A code an owner types for a menu item (its PLU) or a stock item (its SKU). Two lists that never share codes, matched without case. Say menu item code or stock item code where both could be meant | row number, external id |
| recipe | (WMS, lane 7) | What one sale of a menu item uses of stock items. The only link between the two lists | bill of materials, BOM |
| base unit | `BaseUnit`: `gram`, `millilitre`, `piece` | The unit a stock item is counted in | UOM, unit of measure |
| quantity | `Grams`, `Millilitres`, `Pieces` | A whole number of base units | qty |
| pack size | `PackSize` | A named pack and how many base units it holds | conversion, case size |
| source id | `SourceIds` | The id of a record in another system (AutoCount, StoreTrack, FeedMe, StoreHub) | external id, legacy id, AutoCount code |
| source system | `SourceSystem` | That other system | vendor, integration |

## Money

| Term | In code | Meaning | Not |
|---|---|---|---|
| sen | `Sen`, `sen()` | Money as a whole number of sen. A field holding one ends in `Sen` (`costSen`) | cents, amount (alone) |
| money rules version | envelope field `moneyRulesVersion` | The version of the money rules an event with money was worked out under. Each pillar numbers its own: POS's is money-engine's rules, WMS's is its valuation rules and starts at 1. Read it together with the event's kind, never as one number shared across the system | pricing version, rules version (alone) |
| bill | `BillId` | The record of a paid order | invoice, check, tab, closed order |
| receipt | | The printed or sent copy of a bill | bill (for the copy) |
| receipt number | `ReceiptNumber` | The number a receipt carries, station code, business day and counter: `A-20261118-0001` | bill number, invoice number, order number |
| receipt counter | `ReceiptCounter` (lane 4) | The running count at the end of a receipt number, a whole number; what the kitchen prints to match a ticket to a receipt | receipt number (for the count alone) |
| token number | `TokenNumber` (lane 4) | The number on a buzzer or a clip, 1 to the token pool's size | tag, tag number, ticket number |
| member | `MemberId` | A customer who joined the CRM | user, account, contact, customer (in names) |
| supplier | `SupplierId` | Who the group buys stock from | vendor, creditor |
| KDS ticket | `KdsTicketId` | One order as the kitchen sees it on a KDS display | kitchen order, docket, chit |

## Ids and records in general

| Term | In code | Meaning |
|---|---|---|
| record id | `RecordId` | The id of a record a feature keeps that has no shared type yet. Two systems naming the same thing use its shared id instead |
| event | `EventId`, envelope `kind` | One fact in the log; `kind` is its name |
| command | `CommandId` | A request to change something, answered with events or a refusal |
| series | `Series` | One binding's run of a station's sales |
| webhook | `defineWebhook`, `Webhook`, a feature's `webhooks` | What the outside party behind a seam posts to the cloud on its own (a payment rail saying a payment is held), heard at `/webhooks/<seam>/<adapter>` by the one feature that follows that seam; its commands are issued as the system actor of the webhook's name |

## Names that mean two things

| Word | Say instead |
|---|---|
| item | menu item (menu, POS, KDS, CRM), stock item (WMS). Inside one system's own names, the bare word is that system's |
| order | order (a diner's, at a station or on the ordering site), outlet order (an outlet asks the warehouse for stock), purchase order (the group asks a supplier) |
| delivery | delivery (to a diner, from the ordering site), supplier delivery (stock a supplier brings to a stock location) |
| delivery order | only the supplier's document (DO) that comes with a supplier delivery |
| invoice | supplier invoice (a supplier bills the group); e-invoice (the group's to LHDN). A bill is never an invoice |
| day | business day (outlet), warehouse day (warehouse) |
| number | receipt number, receipt counter, token number, call number (online pickup) |
| category | category (a menu item's), stock category (a stock item's), menu section (where it sits on the menu) |
| void | void (cancel a card payment inside its batch), voided (a voucher card); never for a stock item or a menu item |
| end | the last verb of a list entry's life in new names (rule 3) |
