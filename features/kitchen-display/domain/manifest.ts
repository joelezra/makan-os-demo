import { declareFeature, defineFeature, down } from '@makan/contracts';
import {
  ApplyPriority,
  BumpKdsTicket,
  MarkItemNotComing,
  EndUnfinishedKdsTicket,
  TakeKitchenSetup,
  TakePeerBump,
  TakePeerReady,
  BumpLine,
  CloseRestoredKdsTicket,
  EndKdsOutage,
  HandOrderToPaper,
  RecordKitchenSlipPrinted,
  RecordKitchenSlipNotPrinted,
  MoveKdsTicketToPaper,
  PrioritiseOrder,
  RecallKdsTicket,
  ReceiveKdsTicket,
  RecordKitchenPressure,
  RecordStationLink,
  SendOrderToKitchen,
  SetItemCooking,
  SetKitchenDepartment,
  SetKdsView,
  CloseKitchenAlert,
  SetKitchenSettings,
  StartKdsTicket,
  TakeBackBump,
  UnprioritiseOrder,
  commands,
} from './commands.ts';
import { decider } from './decider.ts';
import {
  BumpTakenBack,
  ItemCookingSet,
  KdsOutageEnded,
  KdsOutageStarted,
  KdsTicketHandledOnPaper,
  KdsTicketPrioritised,
  KdsTicketReady,
  KdsTicketReceived,
  KdsTicketRecalled,
  KdsTicketStarted,
  KdsTicketUnprioritised,
  KdsViewSet,
  KdsItemNotComing,
  KitchenAlertClosed,
  KdsTicketLeftUnfinished,
  KitchenSetupTaken,
  KitchenSlipPrinted,
  KitchenSlipNotPrinted,
  KitchenDepartmentSet,
  KitchenPressureEased,
  KitchenSettingsSet,
  KitchenUnderPressure,
  LineBumped,
  OrderHandledOnPaper,
  OrderPrioritised,
  OrderSentToKitchen,
  OrderUnprioritised,
  StationLinkBack,
  StationLinkLost,
  events,
} from './events.ts';
import { projections } from './projections.ts';
import { stationReactions } from './reactions.ts';
import { OutletSet } from '../../organisation/domain/index.ts';
import { BillIssued, BowlAdded, BowlRemoved, DraftEnded, LineAdded, LineQuantityChanged, LineRemoved } from '../../bill-and-receipt/domain/index.ts';
import { ListingSet, PriceOrTariffChanged } from '../../menu-catalogue/domain/index.ts';
import { OnlineOrderSentToKitchen } from '../../ordering-site/domain/index.ts';
import { ordersDue } from './orders-due.ts';

/** What every KDS command on one ticket may be refused for: the ticket is not on this KDS, or it is not open. */
const ON_A_TICKET = ['unknown ticket', 'ticket not open'] as const;

/** What a manager's order on an outlet may be refused for. */
const AT_AN_OUTLET = ['unknown outlet'] as const;

/**
 * The kitchen at Kampong Mala (fnb-pos docs/spec/kds.md, design
 * docs/design/2026-11-18-kds): a kiosk hands each paid order to the KDS as
 * one `order sent to kitchen`, the KDS queues its bowls and drinks by
 * deadline in each department, the cook bumps them as the queue says, and a
 * kiosk that cannot reach the KDS prints a paper slip and keeps selling.
 */
export const declared = declareFeature(commands, events)({
  name: 'kitchen-display',
  pillar: 'KDS',
  intent: 'The kitchen display: each paid order from the kiosks as one ticket, queued by deadline in each kitchen department so the cooks make what is next, bumped bowl by bowl, ready on the Ready strip to buzz; a paper slip when the KDS is gone.',
  commands: {
    'send order to kitchen': { command: SendOrderToKitchen, emits: ['order sent to kitchen'], refuses: ['order already sent'] },
    'hand order to paper': { command: HandOrderToPaper, emits: ['kds outage started', 'order handled on paper'], refuses: ['unknown order', 'order already taken'] },
    'record kitchen slip printed': { command: RecordKitchenSlipPrinted, emits: ['kitchen slip printed'], refuses: ['no slip due'] },
    'record kitchen slip not printed': { command: RecordKitchenSlipNotPrinted, emits: ['kitchen slip not printed'], refuses: ['no slip due'] },
    'end kds outage': { command: EndKdsOutage, emits: ['kds outage ended'], refuses: ['no outage open'] },
    'receive kds ticket': { command: ReceiveKdsTicket, emits: ['kds ticket received'], refuses: ['unknown order', 'ticket already received'] },
    'start kds ticket': { command: StartKdsTicket, emits: ['kds ticket started'], refuses: [...ON_A_TICKET, 'ticket already started'] },
    'bump line': { command: BumpLine, emits: ['kds ticket started', 'line bumped', 'kds ticket ready'], refuses: [...ON_A_TICKET, 'no such bowl or drink', 'already done'] },
    'bump kds ticket': { command: BumpKdsTicket, emits: ['kds ticket started', 'line bumped', 'kds ticket ready'], refuses: ON_A_TICKET },
    'mark item not coming': { command: MarkItemNotComing, emits: ['kds ticket started', 'line bumped', 'kds item not coming', 'kds ticket ready'], refuses: [...ON_A_TICKET, 'no such bowl or drink', 'already done', 'note required', 'note only with other', 'note too long'] },
    'take kitchen setup': { command: TakeKitchenSetup, emits: ['kitchen setup taken'], refuses: [] },
    'end unfinished kds ticket': { command: EndUnfinishedKdsTicket, emits: ['kds ticket left unfinished'], refuses: ON_A_TICKET },
    'take peer bump': { command: TakePeerBump, emits: ['kds ticket started', 'line bumped', 'kds ticket ready'], refuses: [...ON_A_TICKET, 'no such bowl or drink', 'already done'] },
    'take peer ready': { command: TakePeerReady, emits: ['kds ticket ready'], refuses: ON_A_TICKET },
    'take back bump': { command: TakeBackBump, emits: ['bump taken back'], refuses: ['unknown ticket', 'ticket not open', 'no bump to take back'] },
    'recall kds ticket': { command: RecallKdsTicket, emits: ['kds ticket recalled'], refuses: ['unknown ticket', 'ticket not ready', 'business day closed for recall'] },
    'close restored kds ticket': { command: CloseRestoredKdsTicket, emits: ['kds ticket ready'], refuses: [...ON_A_TICKET, 'ticket not restored'] },
    'move kds ticket to paper': { command: MoveKdsTicketToPaper, emits: ['kds ticket handled on paper'], refuses: ['ticket already on paper'] },
    'record station link': { command: RecordStationLink, emits: ['station link lost', 'station link back'], refuses: ['link unchanged'] },
    'record kitchen pressure': { command: RecordKitchenPressure, emits: ['kitchen under pressure', 'kitchen pressure eased'], refuses: ['pressure unchanged', 'pressure held too short'] },
    'apply priority': { command: ApplyPriority, emits: ['kds ticket prioritised', 'kds ticket unprioritised'], refuses: ['ticket not open'] },
    'set kitchen settings': { command: SetKitchenSettings, emits: ['kitchen settings set'], refuses: [...AT_AN_OUTLET, 'overdue not after warn', 'eased not below pressure', 'critical not above pressure', 'critical eased not below critical', 'settings unchanged'] },
    'set kitchen department': { command: SetKitchenDepartment, emits: ['kitchen department set'], refuses: [...AT_AN_OUTLET, 'name taken', 'too many departments', 'no department takes unnamed items'] },
    'set item cooking': { command: SetItemCooking, emits: ['item cooking set'], refuses: [...AT_AN_OUTLET, 'unknown item', 'unknown department'] },
    'prioritise order': { command: PrioritiseOrder, emits: ['order prioritised'], refuses: [...AT_AN_OUTLET, 'note required', 'note only with other', 'note too long', 'already prioritised'] },
    'close kitchen alert': { command: CloseKitchenAlert, emits: ['kitchen alert closed'], refuses: [...AT_AN_OUTLET, 'alert closed', 'note required', 'note too long'] },
    'set kds view': { command: SetKdsView, emits: ['kds view set'], refuses: [...AT_AN_OUTLET, 'not a kds of the outlet', 'unknown department'] },
    'unprioritise order': { command: UnprioritiseOrder, emits: ['order unprioritised'], refuses: [...AT_AN_OUTLET, 'not prioritised'] },
  },
  events: {
    'order sent to kitchen': OrderSentToKitchen,
    'order handled on paper': OrderHandledOnPaper,
    'kds outage started': KdsOutageStarted,
    'kds outage ended': KdsOutageEnded,
    'kds ticket received': KdsTicketReceived,
    'kds ticket started': KdsTicketStarted,
    'line bumped': LineBumped,
    'bump taken back': BumpTakenBack,
    'kds ticket ready': KdsTicketReady,
    'kds ticket recalled': KdsTicketRecalled,
    'kds ticket handled on paper': KdsTicketHandledOnPaper,
    'kds ticket prioritised': KdsTicketPrioritised,
    'kds ticket unprioritised': KdsTicketUnprioritised,
    'kitchen under pressure': KitchenUnderPressure,
    'kitchen pressure eased': KitchenPressureEased,
    'station link lost': StationLinkLost,
    'station link back': StationLinkBack,
    'kitchen settings set': KitchenSettingsSet,
    'kitchen department set': KitchenDepartmentSet,
    'item cooking set': ItemCookingSet,
    'order prioritised': OrderPrioritised,
    'order unprioritised': OrderUnprioritised,
    'kds view set': KdsViewSet,
    'kds item not coming': KdsItemNotComing,
    'kitchen alert closed': KitchenAlertClosed,
    'kds ticket left unfinished': KdsTicketLeftUnfinished,
    'kitchen setup taken': KitchenSetupTaken,
    'kitchen slip printed': KitchenSlipPrinted,
    'kitchen slip not printed': KitchenSlipNotPrinted,
  },
});

/** The outlet's kitchen settings, departments and item cooking reach every station of the outlet, the KDS queues by them, and a manager's priorities reach the KDS that answers them. */
const toStations = [down(KitchenSettingsSet), down(KitchenDepartmentSet), down(ItemCookingSet), down(OrderPrioritised), down(OrderUnprioritised), down(KdsViewSet), down(KitchenAlertClosed)];

export const manifest = defineFeature(declared, { decider, records: [], projections: [...projections, ordersDue], processes: [], seams: [], consumes: [OutletSet, ListingSet, PriceOrTariffChanged, BowlAdded, BowlRemoved, LineAdded, LineQuantityChanged, LineRemoved, DraftEnded, BillIssued, OnlineOrderSentToKitchen], stationReactions, toStations });
