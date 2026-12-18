# menu-item-list

The group's menu item list: every item it sells, with its name, its PLU
code, its category, the weight of one piece, its Malay and Chinese names and
its ids in the outside POS systems the group imports sales from (FeedMe and
StoreHub). A kernel feature (pillar none): the POS menu, the bill, the KDS,
CRM and WMS read the same `MenuItemId` and the same `menu-item-list` view without
importing one another (contract D3, D4). MAP.gen.md lists what the code
declares.

## Words

- **Menu item**: one thing the group sells, named once. What it sells for,
  its section, picture, cost and sold-out state are the POS menu's
  (menu-catalogue listings), not this list's.
- **Item code (PLU)**: the menu's code for an item, one list beside WMS's
  SKUs. Codes match case aside (`foldKey`), as WMS matches its SKUs, so
  `ML-001` and `ml-001` are one code; an item keeps the case it was given.
- **Source id**: an item's id in FeedMe or StoreHub. A sales import from that
  system finds each sold line's item by it (`menu-item-source-ids`). Ids match
  case aside too. One id per system per item; an id another item holds is
  refused (`source id taken`, naming the system and the id, as WMS names
  its own); a cleared id may go to another item.

## Decisions

- Recipes point at a menu item, which may map to an outside POS item; SKUs
  (WMS) and PLUs (this list) are two lists linked by recipes (Joel
  2026-12-11, contract D3 and D4). WMS declares the recipe; this feature
  gives it `MenuItemId` and the list to point at.
- The list moved here from menu-catalogue (lane 3, 2026-12-12). The kinds
  `item created`, `item updated`, `item local names set` and
  `item deactivated` kept their names; `item created` and `item updated`
  are version 3, which drop the own listing that versions 1 and 2 carried.
  Staging events written before the move read with that listing dropped, so
  a staging menu needs its listings set again. There is no live data yet.
- A change of an outside id is two `menu item source ids set` events, the clear
  first, so the `menu-item-source-ids` view keys each row by one id.
