import { z } from 'zod';
import { GROUP_KIND, OUTLET_KIND, RecordId, defineEvent } from '@makan/contracts';
import { CalendarDate, CardScheme, Deadline, GrossTurnoverSelection, LandlordName, LandlordProtocol, Machines, NamedWallet, TenderCode, TimeOfDay } from './commands.ts';
import { END_REASON_MOST } from './values.ts';

/** Tender codes as a landlord holds them: complete, a code for every tender scheme, so every confirmed tender lands in a column. */
export const TenderCodeMap = z.object({
  cards: z.record(CardScheme, TenderCode),
  wallets: z.array(z.object({ walletName: NamedWallet, code: TenderCode })).max(20),
  anyOtherWallet: TenderCode,
  cashback: TenderCode,
});
export type TenderCodeMap = z.infer<typeof TenderCodeMap>;

export const LandlordTerms = z.object({
  landlordId: RecordId,
  name: LandlordName,
  protocol: LandlordProtocol,
  tenderCodes: TenderCodeMap,
  grossTurnover: GrossTurnoverSelection,
  sendAt: TimeOfDay,
  deadline: Deadline,
  windowDays: z.number().int().min(1),
  correctionDays: z.number().int().min(1),
});
export type LandlordTerms = z.infer<typeof LandlordTerms>;

export const LandlordSet = defineEvent({
  kind: 'landlord set',
  version: 1,
  intent: "A landlord's terms as they now stand: protocol, tender codes, gross turnover, send time, deadline, window and correction days.",
  payload: LandlordTerms,
  traits: GROUP_KIND,
});

export const LandlordSalesFeedSet = defineEvent({
  kind: 'landlord sales feed set',
  version: 1,
  intent: "The outlet reports to this landlord under these machine ids, from this business day on.",
  payload: z.object({ landlordId: RecordId, machines: Machines, fromDay: CalendarDate }),
  traits: OUTLET_KIND,
});

/** The reason an owner gave for ending a feed, trimmed and not blank. */
export const EndedBecause = z.string().min(1).max(END_REASON_MOST).brand<'EndedBecause'>();

export const LandlordSalesFeedEnded = defineEvent({
  kind: 'landlord sales feed ended',
  version: 1,
  intent: "The outlet's feed ended after this business day, with the owner's reason.",
  payload: z.object({ lastDay: CalendarDate, reason: EndedBecause }),
  traits: OUTLET_KIND,
});

export const events = [LandlordSet, LandlordSalesFeedSet, LandlordSalesFeedEnded] as const;
