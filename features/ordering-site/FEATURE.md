# ordering-site

The outlet's own ordering site (Kampong Mala takeaway, km-takeaway design
section 3.2): a diner fills bowls by portions on the cabinets, adds drinks and
snacks, pays online, and the order reaches the kitchen only once it is paid.

This folder holds the personal order (one diner, the host). Group orders
behind the outlet's setting are #169's shape, delivery #172's, the site pages
#170's and the settings pages #171's.

## Words

- **Online draft**: an order being built on the site, before it is paid. A
  diner holds a **diner key**, a bearer code the cloud mints once; no event,
  log or decider ever sees it.
- **Diner lines**: one diner's bowls, drinks and snacks, written as a whole
  list at a revision; the same revision again changes nothing, an older one is
  refused `stale lines`.
- **Share**: what one diner owes once the draft is priced. A personal order
  has one; `start share payment` prices the draft and starts its payment in
  one append.
- **Held, captured, released**: the payment rail authorised the share payment, took
  it, or gave it back. The order goes to the kitchen only once every share is
  held; the money is taken after.
- **Online bill**: one per paid order, its own kind (`online bill issued`), not
  the kiosk's `bill issued`: that one is station-raised, and a cloud command
  cannot emit a station-raised kind (T09). Both are built on the one sale
  (bill-and-receipt `sale.ts`), so a reader folds one shape.

## Decisions

- The online bill is on the sale path: it carries the legal entity's tax
  identity in its envelope, as every sale kind will (the spine's pick). Its
  logic PR therefore needs the legal entity (#76) before it can issue one.
- Settings are two documents: the operating settings a manager sets per
  outlet, and the money settings (delivery fee, minimum and area, minimum
  share) the owner alone sets (vision 7). Defaults only where Joel gave them;
  the cut-off has none.
- Every event is cloud-raised about one outlet, so each takes its outlet's
  trading mode when appended (#200): a test outlet's order reaches no report.
- Until menu-catalogue declares listings and option groups (#162), they are
  record ids here; the wire shape stays the same when their brands arrive.
