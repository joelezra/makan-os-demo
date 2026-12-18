# suite-sales

The suite's bridge from our own POS into stock (contract section 7, lane 8): when a station of an outlet closes its
business day, the outlet's sales that day on our own kiosks are recorded at its
stock location with WMS's `record outlet sales`, so the recipes turn them into stock used. It runs only where WMS and
POS are both on (pillar `WMS` and `POS`): a WMS-only group never has it and takes its sales from FeedMe or StoreHub
imports instead. WMS never imports POS, nor POS WMS; this feature is the one place that reads both.

## Shape

- `outlet-business-day-sales` (outlet and business day): each menu item sold, from `bill issued`. The business day is
  the event's, so the outlet's reporting hour decides it.
- A refund moves no stock: what it takes back was already made (integration owner's ruling, Dec 12). So refunds are not
  read here, and the day keeps what its bills sold.
- A bowl counts once, as grams of its soup base (its weighed line). A soup with a fixed amount adds a second line of the
  same menu item, counted once: that is the bowl's price, never a second sale, so it is left out. A soup base's recipe
  in WMS is therefore per grams sold.
- `record-outlet-sales` reacts to every station's `business day closed` and calls no seam. Each close records the day
  so far, so a station that is offline or never closes holds nothing up. The command id comes from the close event, so
  a retried close is the same command. WMS keys the day by outlet and business day: the same figures again are refused
  as unchanged (three stations closing record the day once), and new figures after a reopen and more sales replace the
  day, giving the earlier figures' stock back first.
- Live trading only, as every process reads: a test outlet's sales never move stock.

## Proof

- `domain/tests`: the folds and the process on fixed events (a bowl once as grams, refunds changing nothing, three
  closes asking the same figures, a reopen's new total, a WMS-only edition never running it).
- `cloud/tests/bridge.test.ts`: end to end in the cloud. A live outlet's kiosks upload their bills and closes through
  the ingest route; u1's close records the day once, u2's close records nothing more, and a reopen, a sale and a close
  replace the day, with stock on hand taking only the new total. A refund recorded after a close leaves the next
  close with the same figures, so nothing new is recorded and stock on hand stays as it was. This test is how verify
  credits `record-outlet-sales` (proven elsewhere, F10): the process reads live trading only, and the emulator trades as
  test.
- `checks`: a check shows each outlet's business day sales, and the recipe closes the demo shop's day and shows that a
  test outlet records no sales and moves no stock.

## Limits

- A station that uploads its bills after the last close of the day is folded at the outlet's next close of that day only.
  The Sales in page shows when each outlet's day was last recorded.
- A test outlet (the demo shop, a rehearsal) moves no stock: run a rehearsal of the bridge at a live outlet.
- Fixed per-bowl stock (a container, a sachet) waits on Joel: today only the soup base's recipe moves stock for a bowl.
