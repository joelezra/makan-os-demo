import { declareFeature, defineFeature } from '@makan/contracts';
import { BillIssued, PaymentConfirmed } from '../../bill-and-receipt/domain/index.ts';
import { landlordEndpoint } from '../../../seams/landlord-endpoint/port/index.ts';
import { EndLandlordSalesFeed, SetLandlord, SetLandlordSalesFeed, commands } from './commands.ts';
import { decider } from './decider.ts';
import { LandlordSalesFeedEnded, LandlordSalesFeedSet, LandlordSet, events } from './events.ts';
import { projections } from './projections.ts';

/**
 * The declaration: every command with what it emits and refuses, every event
 * kind, checked against this folder's `commands` and `events` tuples. The
 * decider is typed from `typeof declared`. Every setting is the owner's
 * alone (`owner only`, the staff gate's refusal).
 */
export const declared = declareFeature(commands, events)({
  name: 'landlord-feed',
  pillar: 'POS',
  intent:
    "The landlord sales feed: each mall operator (landlord) an outlet reports gross turnover to, with its protocol's terms, each outlet's machine ids, and the outlet's business days by hour as the landlord sees them, rendered in the landlord's format (Tangent SalesHourly for TRX). The daily send through the landlord endpoint seam comes with the next unit.",
  commands: {
    'set landlord': { command: SetLandlord, emits: ['landlord set'], refuses: ['unknown landlord', 'tender code missing'] },
    'set landlord sales feed': { command: SetLandlordSalesFeed, emits: ['landlord sales feed set'], refuses: ['unknown outlet', 'unknown landlord', 'machine id taken', "machine id not in the landlord's form", 'station not at outlet'] },
    'end landlord sales feed': { command: EndLandlordSalesFeed, emits: ['landlord sales feed ended'], refuses: ['no feed', 'reason required'] },
  },
  events: {
    'landlord set': LandlordSet,
    'landlord sales feed set': LandlordSalesFeedSet,
    'landlord sales feed ended': LandlordSalesFeedEnded,
  },
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [], seams: [landlordEndpoint], consumes: [BillIssued, PaymentConfirmed] });
