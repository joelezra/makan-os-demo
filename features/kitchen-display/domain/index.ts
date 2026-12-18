/**
 * The domain surface's entry: what the domain shell registers (the fixed
 * export `feature`, read by its generated features.gen.ts) and the only
 * file another feature or another surface may import, with values.ts
 * (dependency-cruiser R01).
 */
export { manifest as feature } from './manifest.ts';
export { itemCooking, kdsBoard, kdsKitchenSetup, kdsOnlineOrders, unattendedStationKitchenAlerts, kdsPeerWork, kdsPriorities, kdsPulse, kdsTicket, kdsViews, kitchenDepartments, kitchenPath, kitchenPressureBusinessDay, kitchenQueue, kitchenOrdersBusinessDay, kitchenSettings, orderPriorities, outletKdsViews } from './projections.ts';
export { kitchenAlerts } from './kitchen-alerts.ts';
export { lineOf, snacksOf } from './queue.ts';
export { ItemCookingSet, KdsItemNotComing, KdsViewSet, KitchenDepartmentSet, KitchenSettingsSet, OrderSentToKitchen, KdsTicketHandledOnPaper, KdsTicketReady, KdsTicketReceived, LineBumped } from './events.ts';
