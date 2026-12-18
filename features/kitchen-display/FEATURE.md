# kitchen-display

The kitchen display at Kampong Mala. A diner pays at kiosk u1 or u2; within 3
seconds the kitchen tablet (station kind `kds`) shows one ticket: the buzzer
number, dine in or takeaway, each bowl with its clip, weight, soup, spice
and add-ons, then drinks. The cook marks each bowl and drink done; the last
one makes the ticket ready, its number goes to the Ready strip, and the
kiosks free the buzzer and clips. If the tablet is gone for 30 seconds, the
kiosk prints a paper kitchen slip and keeps selling; when the tablet is
back, those orders show as a count, never as live work.

Who it is for: the cooks and the pass, and an ambient agent watching the
kitchen through `kds-pulse` without reading a screen.

Behaviour: fnb-pos `docs/spec/kds.md` (K1 to K34). Shape and its reasons:
`docs/design/2026-11-18-kds/RATIONALE.md`.

## Decisions

- **One handoff event.** The kiosk records `order sent to kitchen`, the
  kitchen's own copy of a paid order built from the bill, with no money
  field. The KDS reads only that event, and the paper slip prints from it, so
  ticket and slip cannot disagree and no amount reaches the kitchen.
- **The acknowledgement is a record.** A kiosk knows the KDS took an order
  when the KDS's `kds ticket received` comes back over the LAN; no transport
  flag decides paper.
- **Glossary names.** CONTEXT.md avoids "ticket" alone (Draw), "served"
  (Order collected), "undo" (Recall), "clear" (Bump), "kiosk" and
  "dispatch" (Kitchen path). So the spec's `ticket served` is `kds ticket
  ready`, `ticket received` is `kds ticket received`, and so on; the feature
  is `kitchen-display` because `kitchen` is a common word F04 would flag
  everywhere, and `kds` is the station kind's name.
- **Settings are explicit.** `set kitchen settings` takes every field, so no
  value changes by a silent default.
- **The KDS orders the work.** Each department queues its bowls and drinks
  by start-by (the order's deadline less the item's cook time), started
  orders first and fixed, manager priorities next. The queue changes only
  when an event lands, never on the clock, so nothing jumps under a cook's
  hands. Pressure is one signal per level change (`kitchen under pressure`
  to under pressure or critical, `kitchen pressure eased`, with the
  bottleneck department), never an alert per late order.
  Rule and worked example: RATIONALE section 11.
- **Views come from configuration.** `set kds view` (manager, cloud;
  refuses `not a kds of the outlet` and `unknown department`) sets the view
  a KDS boots into, whole order or one department; with none set it shows
  the whole order. The board has order-type tabs with live counts and an
  all-day count per department for batching. No code per department or
  item: RATIONALE section 12.
- **Several KDSes at one outlet.** Each KDS takes every order and holds the
  whole queue; a projection that reads peers is keyed by the station that
  folds it and folded on stations only, so one KDS never drains another's
  board. RATIONALE section 13.
