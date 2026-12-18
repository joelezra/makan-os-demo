# procurement

Buying from suppliers, on the WMS pillar (fnb-pos `docs/spec/procurement.md`).
Joel ruled on 2026-12-13 that the supplier portal starts at once, that actions
happen on the portal with email notices and WhatsApp for messages that need
the supplier to act, and that outlets order only through the warehouse.

## What it holds now

The orders (`domain/order.ts`): a warehouse's purchase orders, numbered per
group (PO-000001), raised, signed off where the group's settings ask it, sent on
the portal or outside it, confirmed or answered with a proposed change the
manager agrees to or turns down, changed or withdrawn before anything arrives,
and closed when no more is coming. What arrived against each order comes from
the deliveries WMS records with the order's id (`purchase-order-arrivals`).

The deciders are built and six recipes prove the order journeys. A delivery
names its order and order lines through WMS's `record supplier delivery`,
which keeps them as given and never refuses for them. An agreed change scales
each line's expected cost to its new quantity, whole sen, half up. Sending on
the portal is refused `no supplier contact` until supplier contacts land.

## Where it sits

- It reads WMS (stock locations, items, suppliers, deliveries). WMS never
  imports it, so WMS still builds alone.
- It imports no POS, KDS or CRM feature (F18).

## Coming in later PRs

1. Supplier contacts (a personal record), the email sign-in link, the
   `supplier` actor's session, and the supplier portal as its own web entry.
2. The notice settings and the `outbound-message` seam: email and WhatsApp
   behind one port, an emulator inbox, and a message log. No real service is
   connected until Joel picks one (Q-PR-7).
3. Delivery notices, receiving against an order on the stock phone, supplier
   invoices with the three-way match, and held invoices.
