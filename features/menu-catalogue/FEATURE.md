# menu-catalogue

The group's menu as a station sells it: bases weighed at a tariff per 100 g,
spice levels, add-ons and drinks, each with a place in its section and a
picture. Staff set it in the cloud; stations offer and price from the
`menu-items` view. MAP.gen.md lists what the code declares.

## Words

- **Base**: what a bowl is cooked as (Signature mala, Tomato, Clear, Dry
  stir-fry). Weighed at its own tariff per 100 g. A base may add a fixed
  amount to every bowl of it (the dry stir-fry's RM3.00), its own priced line
  under the bowl. Never "soup" or "broth" in a declared name (a command,
  event, projection or record: F07, CONTEXT.md); an item's name is the
  owner's, so the sample menu's "Clear broth" stands.
- **Spice level**: a zero-price modifier on the base, with the chilli count its
  tile shows. The manager sets per base whether it offers one (`price.spice`);
  a base that never said offers none until the manager says (`offersSpice`,
  domain/values.ts).
- **Add-on, drink**: counted lines at their own price.
- **No minimum charge**: a base is charged by weight only. Kampong Mala's
  200 g is bill-and-receipt's minimum weight, the kiosk asking for more
  (Joel 2026-11-06). A base carries no minimum-charge field, so nothing can
  turn one on.

## Decisions

- One name per item. The kiosk translates its own words into 中文 and Melayu,
  never a stored name (Joel 2026-11-06).
- Pictures: one per item through `set item image`, a medium of the public
  `item-image` slot, held on the item's `menu-items` row. Live stations show
  the marked placeholder until station sync brings item media; never a
  stand-in product photo (Joel 2026-11-06, B with pictures). A test outlet's
  kiosk shows bundled sample photos on every sample item but the spice levels,
  gated as the sample menu is: Kampong Mala's own pictures, listed in
  `station/sample-photos/manifest.json` (Joel 2026-11-15).
- A **menu item** is listed in one or more **menu sections**, each
  **listing** at its own price, on the order sources it names, with its
  option groups; at most one listing per section (km-takeaway design 3.10).
  The listing `set menu item` makes with the item is its own: it shares the
  item's id, its section never changes (`section is fixed`), and it is the
  one the stations sell, so in a section they sell it names both stations.
  Until the stations sell by listing, any other listing is an ingredient, on
  the ordering site only (Deep-Fried Lotus Root: a snack at the kiosk and an
  ingredient online). An item from before listings reads as its own listing
  on the stations (`item created` and `item updated` version 2, upcast).
- An **item code** comes from the costing file and is never given to another
  item, even one taken off (`item-codes`). A **category** is the owner's
  grouping. An **item cost** is kept day by day (`item cost set`), owner only.
- An ingredient sells by the portion (grams at a price per portion) or by the
  piece (build chief, 2026-12-04); a piece weight on the item, if set, counts
  it toward a bowl's minimum weight.
- **Option groups** are owner data: none exists until the owner makes one.
- Taking an item off is for good and keeps it listed. Sold out is another
  thing: an outlet state, not a menu edit (fnb-pos mvp.md Menu rule 16,
  journey `menu-catalogue.sold-out`), and sold out in every section the item
  is listed in. The outlet manager or the owner marks a base, an ingredient,
  an add-on or a drink sold out, and available again, in the command
  center; every kiosk of the outlet shows it greyed and refuses it. A draft
  that already holds it keeps it. Closing the day does not end it (Joel
  2026-11-29). Marking it from the KDS (`kitchen-display.mark-sold-out`)
  waits for station PINs, so the act names a person.
- The sample menu in the recipes is sample data the client replaces.
