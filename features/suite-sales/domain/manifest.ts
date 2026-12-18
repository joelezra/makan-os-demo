import { declareFeature, defineFeature } from '@makan/contracts';
import { BusinessDayClosed } from '../../business-day/domain/index.ts';
import { BillIssued } from '../../bill-and-receipt/domain/index.ts';
import { decider } from './decider.ts';
import { recordOutletSales } from './process.ts';
import { projections } from './projections.ts';

/**
 * The suite's bridge from our own POS into WMS (contract section 7): it
 * folds each outlet's issued bills by business day (a refund moves no
 * stock), and records the day at the outlet's stock location each time a
 * station closes it. It
 * needs both WMS and POS on, so a group that runs WMS alone never gets it;
 * it owns no command or event, and issues WMS's `record outlet sales`.
 */
export const declared = declareFeature([], [])({
  name: 'suite-sales',
  pillar: ['WMS', 'POS'],
  intent: "Brings each outlet's sales on our own POS into stock: its issued bills folded by business day (a refund moves no stock), recorded at its stock location as each station closes the day. Runs only where both WMS and POS are on.",
  commands: {},
  events: {},
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [recordOutletSales], seams: [], consumes: [BillIssued, BusinessDayClosed] });
