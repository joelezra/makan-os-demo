/**
 * The stock station app's pages (entry `stock-station`, stock-station.html):
 * what a phone records once a manager authorised it as a stock station of one
 * stock location (organisation's stations). Public as pages, since the phone
 * signs in as its station, never as staff; every call carries the station.
 * Kept out of /stock/, the command centre's stock pages. values.ts gathers
 * them into the feature's routes.
 */
export const STOCK_STATION_ROUTES = {
  stockStation: { path: '/stock-station', access: 'public', entry: 'stock-station', intent: "The stock phone's home: the stock location it records at, and what it can record there: a supplier's delivery, a transfer sent, a transfer received, waste." },
  stockStationSupplierDelivery: { path: '/stock-station/supplier-delivery', access: 'public', entry: 'stock-station', intent: "A supplier's delivery recorded at the phone's stock location as it is counted at the door: the supplier, its document, and each stock item taken in." },
  stockStationSendTransfer: { path: '/stock-station/send-transfer', access: 'public', entry: 'stock-station', intent: "A transfer sent from the phone's stock location to another: each stock item and the quantity that leaves, from what is on hand there." },
  stockStationReceiveTransfer: { path: '/stock-station/receive-transfer', access: 'public', entry: 'stock-station', intent: "A transfer received at the phone's stock location: each one on its way here, and the quantity that arrived on each line, keyed as counted." },
  stockStationWaste: { path: '/stock-station/waste', access: 'public', entry: 'stock-station', intent: "Waste thrown away at the phone's stock location, logged one stock item at a time: its weight on the scale, the reason from the group's list and photos of it on the scale, then what was logged here lately and whether a manager signed it off." },
} as const;
