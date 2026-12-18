# Menu

What is sold: menu items (the PLU), their listings at outlets, prices and tariffs, option groups. The ordering site, POS, KDS and CRM read it; WMS reaches it only through recipes.

## Terms

| Term | Meaning |
|---|---|
| menu item | See shared.md. Today's menu-catalogue events say `item` (`item created`); they are on the wire and kept. New names say `menu item` |
| listing | A menu item offered at one outlet or station, at a price |
| tariff | The per-100 g price of a base sold by weight |
| section | The menu section a listing belongs to, fixed by the product: base, ingredient, spice, add-on, drink |
| ingredient | A menu item listed in the ingredient section: what a diner takes from the display cabinet with tongs, or picks by the portion on the ordering site. Not a stock item |
| category | The owner's grouping of menu items (Vegetables & Mushrooms); the cabinets are laid out by it. Not a menu section, not a stock category |
| cabinet | The ordering site's picture of an outlet's display cabinets: trays of ingredients, laid out by category |
| cabinet place | Which cabinet and tray position an ingredient listing sits at |
| look | The shape and one to three colours a menu item is drawn with in the cabinet |
| option group | A set of choices a menu item offers (a spice level, a size) |
| sold out | A menu item an outlet cannot sell now; `available` again when it can |

Command and event names below are on the wire (stored events, station builds) and stay as they are (README rule 9).

## Feature `menu-catalogue`

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `mark item available` | marks a sold-out item available again | `item marked available` |
| `mark item sold out` | marks an item sold out at an outlet | `item marked sold out` |
| `remove listing` | takes one of an item's listings off the menu | `listing removed` |
| `set item cost` | records what an item costs from a day on | `item cost set` |
| `set item image` | gives an item its picture | `item image set` |
| `set listing` | lists an item in a menu section, or changes that listing | `listing set` |
| `set option group` | makes an option group, or changes one | `option group set` |
| `set menu item look` | gives a menu item its look in the ordering site's cabinet, a shape and colours (lane 3) | `menu item look set` |
| `set cabinet place` | puts an ingredient listing's tray at its place in the ordering site's cabinets (lane 3) | `cabinet place set` |

### Events

| Name | Meaning |
|---|---|
| `item cost set` | An item's cost from a day on was recorded |
| `item image set` | An item's picture changed |
| `item marked available` | An item is on sale again at the outlet |
| `item marked sold out` | An item is sold out at the outlet |
| `listing removed` | One of an item's listings left the menu |
| `listing set` | An item's listing in a section changed |
| `option group set` | An option group was made or changed |
| `price or tariff changed` | An item's price changed |
| `menu item look set` | A menu item's look in the cabinet changed, with the look it replaced (lane 3) |
| `cabinet place set` | An ingredient listing's tray moved in the cabinets, with the place it left (lane 3) |

### Projections

| Name | Meaning |
|---|---|
| `base-tariffs` | looks at the price per 100 g of each base on the menu |
| `item-costs` | looks at what each item costs, day by day |
| `menu-items` | looks at the menu |
| `option-groups` | looks at the option groups |
| `ordering-site-menu` | public: the menu the ordering site shows, one row for the group, as `menuItems`, `categories`, `optionGroups` and `soldOut`; no cost, no code (lane 3) |
| `sold-out-items` | looks at what is sold out |

### Refusals

| Name | Refused by |
|---|---|
| `item deactivated` | `mark item sold out`, `remove listing`, `set item image`, `set item local names` and 2 more; **kept, with its event** |
| `not a kds of the outlet` | `mark item available`, `mark item sold out`; the device is not a kitchen display bound to the outlet (same name as kitchen-display's `set kds view`) |
| `not an ingredient listing` | `set cabinet place`; only an ingredient listing has a tray (lane 3) |
| `tariff not whole per 50 g` | `set listing`; a base's price per 100 g halves to a whole sen, so every customer sees it per 50 g |
| `section is fixed` | `remove listing`, `set listing` |
| `spice never sells out` | `mark item sold out` |
| `spice not set` | `set listing` |
| `stations sell one listing` | `set listing` |
| `unknown item` | `deactivate menu item`, `mark item available`, `mark item sold out`, `remove listing` and 6 more; means unknown menu item |
| `unknown listing` | `remove listing`, `set cabinet place`, `set listing` |
| `unknown option` | `set option group` |
| `unknown option group` | `set listing`, `set option group` |
| `unknown outlet` | `mark item available`, `mark item sold out` |

## Feature `menu-item-list`

The menu item list (PLU), a kernel feature (pillar none) both the menu and WMS's recipes read. Source systems: `feedme`, `storehub`.

### Commands

| Name | Meaning | Emits |
|---|---|---|
| `set menu item source ids` | sets a menu item's ids in other systems (lane 3) | `menu item source ids set` |
| `set menu item` | adds a menu item to the list or changes one (lane 3: moved from menu-catalogue, wire name kept) | `item created`, `item updated` |
| `set item local names` | gives a menu item its Malay and Chinese names (lane 3: moved from menu-catalogue, wire name kept) | `item local names set` |
| `deactivate menu item` | takes a menu item off the list (lane 3: moved from menu-catalogue, wire name kept). **kept: rule 3 says end** | `item deactivated` |
| `set category local names` | gives a category its Malay and Chinese names (lane 3) | `category local names set` |

### Events

| Name | Meaning |
|---|---|
| `menu item source ids set` | A menu item's ids in other systems were set (lane 3) |
| `item created` | A menu item joined the list (lane 3: moved from menu-catalogue, wire name kept). **kept: bare `item`** |
| `item updated` | A menu item's name, code, category or place changed (lane 3: moved from menu-catalogue, wire name kept). **kept: bare `item`** |
| `item local names set` | A menu item's Malay and Chinese names changed (lane 3: moved from menu-catalogue, wire name kept) |
| `item deactivated` | A menu item left the list (lane 3: moved from menu-catalogue, wire name kept). **kept: bare `item`, and `deactivate`** |
| `category local names set` | A category's Malay and Chinese names changed, with the names they replaced (lane 3) |

### Projections

| Name | Meaning |
|---|---|
| `menu-item-source-ids` | looks up a menu item by its id in another system (lane 3) |
| `item-codes` | looks at which menu item holds each menu item code (lane 3: moved from menu-catalogue, wire name kept) |
| `menu-item-list` | looks at every menu item on the list, listed at an outlet or not (lane 3) |
| `menu-categories` | each category by its English name, with its Malay and Chinese names and the menu items in it; one row for the group (lane 3) |

### Refusals

| Name | Refused by |
|---|---|
| `source id taken` | (lane 3) |
| `item code taken` | (lane 3: moved from menu-catalogue, wire name kept) |
| `unknown category` | `set category local names`; a name for a category no menu item still on the list holds (lane 3) |
| `unknown item` | means unknown menu item (lane 3: moved from menu-catalogue, wire name kept) |
| `item deactivated` | **kept, with its event** (lane 3: moved from menu-catalogue, wire name kept) |
