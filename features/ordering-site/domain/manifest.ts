import { declareFeature, defineFeature, down, type EventOf } from '@makan/contracts';
import { AutomaticOfferPublished, OfferArchived } from '../../crm/domain/index.ts';
import { onlinePayment } from '../../../seams/online-payment/port/index.ts';
import {
  AdvanceOnlineDrafts,
  EndOnlineDraft,
  MarkOnlineOrderCollected,
  RecordCheckoutOpened,
  RecordPaymentAnswer,
  ReturnFromCheckout,
  SetDinerLines,
  SetOrderingSiteMoneySettings,
  SetDeliveryTarget,
  SetOrderingSiteSettings,
  StartOnlineDraft,
  StartSharePayment,
  TapSoldOutMenuItem,
  commands,
} from './commands.ts';
import { decider } from './decider.ts';
import {
  CheckoutOpened,
  DinerLinesSet,
  OnlineBillIssued,
  OnlineDraftEnded,
  OnlineDraftLocked,
  OnlineDraftStarted,
  OrderCollected,
  OnlineOrderSentToKitchen,
  OrderingSiteMoneySettingsSet,
  DeliveryTargetSet,
  OrderingSiteSettingsSet,
  ReturnedFromCheckout,
  SharePaymentCaptured,
  SharePaymentDeclined,
  SharePaymentHeld,
  SharePaymentReleased,
  SharePaymentStarted,
  SoldOutMenuItemTapped,
  events,
} from './events.ts';
import { automaticOfferTerms } from './automatic-offer-terms.ts';
import { advanceOnlineDrafts, processes, webhooks } from './payment-process.ts';
import { projections } from './projections.ts';
import { records } from './records.ts';

const SITE_LIMIT = { max: 3_000, windowMs: 10 * 60_000 } as const;

export const declared = declareFeature(commands, events)({
  name: 'ordering-site',
  pillar: 'POS',
  intent: "The outlet's own ordering site: a diner fills bowls by portions, adds drinks and snacks, pays online, and the order reaches the kitchen once paid. Personal orders here; group orders (#169) and delivery (#172) build on it.",
  commands: {
    'start online draft': {
      command: StartOnlineDraft,
      emits: ['online draft started'],
      refuses: ['unknown outlet', 'ordering closed', 'outlet not taking pickup', 'outlet not taking delivery', 'pickup slot not offered', 'pickup slot full'],
      publicLimit: SITE_LIMIT,
    },
    'set diner lines': {
      command: SetDinerLines,
      emits: ['diner lines set'],
      refuses: ['unknown diner', 'online draft ended', 'draft locked', 'stale lines', 'sold out', 'not on the ordering site', 'choice not allowed'],
      publicLimit: SITE_LIMIT,
    },
    'end online draft': {
      command: EndOnlineDraft,
      emits: ['online draft ended'],
      refuses: ['unknown diner', 'online draft ended', 'not the host', 'payment in flight'],
      publicLimit: SITE_LIMIT,
    },
    'start share payment': {
      command: StartSharePayment,
      emits: ['online draft locked', 'share payment started'],
      refuses: ['unknown diner', 'online draft ended', 'ordering closed', 'nothing on the order', 'bowl under minimum weight', 'sold out', 'not on the ordering site', 'choice not allowed', 'total changed', 'payment in flight', 'share not owed', 'pickup slot full'],
      publicLimit: SITE_LIMIT,
    },
    'return from checkout': {
      command: ReturnFromCheckout,
      emits: ['returned from checkout'],
      refuses: ['unknown diner', 'unknown payment'],
      publicLimit: SITE_LIMIT,
    },
    'tap sold-out menu item': {
      command: TapSoldOutMenuItem,
      emits: ['sold-out menu item tapped'],
      refuses: ['unknown diner', 'online draft ended', 'not sold out'],
      publicLimit: SITE_LIMIT,
    },
    'record checkout opened': { command: RecordCheckoutOpened, emits: ['checkout opened'], refuses: ['unknown payment'] },
    'record payment answer': {
      command: RecordPaymentAnswer,
      emits: ['share payment held', 'share payment declined', 'share payment captured', 'share payment released', 'online bill issued', 'online order sent to kitchen'],
      refuses: ['unknown payment'],
    },
    'advance online drafts': { command: AdvanceOnlineDrafts, emits: ['online draft ended'], refuses: [] },
    'set ordering site settings': { command: SetOrderingSiteSettings, emits: ['ordering site settings set'], refuses: ['unknown outlet', 'delivery not set up'] },
    'set ordering site money settings': { command: SetOrderingSiteMoneySettings, emits: ['ordering site money settings set'], refuses: ['unknown outlet'] },
    'set delivery target': { command: SetDeliveryTarget, emits: ['delivery target set'], refuses: ['unknown outlet'] },
    'mark online order collected': { command: MarkOnlineOrderCollected, emits: ['order collected'], refuses: ['unknown online order', 'not paid yet'] },
  },
  events: {
    'online draft started': OnlineDraftStarted,
    'diner lines set': DinerLinesSet,
    'online draft locked': OnlineDraftLocked,
    'share payment started': SharePaymentStarted,
    'checkout opened': CheckoutOpened,
    'returned from checkout': ReturnedFromCheckout,
    'share payment held': SharePaymentHeld,
    'share payment declined': SharePaymentDeclined,
    'share payment captured': SharePaymentCaptured,
    'share payment released': SharePaymentReleased,
    'online draft ended': OnlineDraftEnded,
    'online bill issued': OnlineBillIssued,
    'online order sent to kitchen': OnlineOrderSentToKitchen,
    'order collected': OrderCollected,
    'sold-out menu item tapped': SoldOutMenuItemTapped,
    'ordering site settings set': OrderingSiteSettingsSet,
    'ordering site money settings set': OrderingSiteMoneySettingsSet,
    'delivery target set': DeliveryTargetSet,
  },
});

const byDinerKey = [SetDinerLines, EndOnlineDraft, StartSharePayment, ReturnFromCheckout, TapSoldOutMenuItem].map((command) => ({ command, from: 'dinerKey', into: 'diner' }));

export const manifest = defineFeature(declared, {
  decider,
  records,
  projections: [...projections, automaticOfferTerms],
  processes,
  seams: [onlinePayment],
  webhooks,
  schedules: [advanceOnlineDrafts],
  bearerCodes: {
    mint: [{ command: StartOnlineDraft, countOf: () => 1, into: 'hostKey', fileOf: (_events, codes) => codes.map((code) => `host,${code}\n`).join('') }],
    resolve: byDinerKey,
    index: [
      {
        event: OnlineDraftStarted,
        entriesOf: (payload) => {
          const { draftId, hostDinerId, hostKey } = payload as EventOf<typeof OnlineDraftStarted>['payload'];
          return [{ keyId: hostKey.keyId, codeKey: hostKey.codeKey, ref: { draftId, dinerId: hostDinerId } }];
        },
      },
    ],
  },
  consumes: [AutomaticOfferPublished, OfferArchived],
  toStations: [down(OnlineOrderSentToKitchen)],
});
