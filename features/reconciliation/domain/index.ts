/**
 * The domain surface's entry: what the domain shell registers, and
 * `reconcileDay`, which the cloud run will call.
 */
export { manifest as feature } from './manifest.ts';
export { eventsDigest, KindName, reconcileDay, reconciliationInForce, runs, SettlementKey, type CloudCopy, type CounterRange, type FigureField, type Rail, type DayFigures, type DayTally, type Gap, type KitchenInput, type LaterOpening, type LegResult, type Reconciled, type ReconcileInputs, type SettlementInput, type Trigger } from './reconcile.ts';
