import { defineStationReaction, type StationContext } from '@makan/contracts';
import { EndDraft } from './commands.ts';
import { openDrafts } from './projections.ts';

/** A draft started on `draftDay` belongs to a closed day at the station (B6): a day before the open one, or the open one while it is closed. */
export const draftDayClosed = (draftDay: string, context: Pick<StationContext, 'businessDay' | 'day'>): boolean => {
  const open = context.businessDay;
  return open !== null && (draftDay < open.date || (draftDay === open.date && context.day === 'closed'));
};

/**
 * A close ends the drafts of the closed day (business-day-close.md B6): a
 * draft whose own business day is closed, or has ended, ends with `day
 * closed`. A draft of the open day ends only while that day is closed, so a
 * draft started after the roll to the next day keeps going. A draft a
 * payment attempt holds is left to its attempt: the attempt ends it, or
 * its abandon does (T2).
 */
export const endDraftsOfAClosedDay = defineStationReaction({
  name: 'end drafts of a closed day',
  intent: 'End each draft whose business day the station has closed or ended, with the reason day closed.',
  reads: openDrafts,
  issues: [EndDraft],
  owed: (row, context) => {
    if (row === undefined) return [];
    const view = context.trading.mode === 'test' ? `test epoch ${String(context.trading.epoch)}` : 'live';
    return row.drafts
      .filter((draft) => !draft.paying)
      .filter((draft) => draftDayClosed(draft.businessDay, context))
      .map((draft) => ({ kind: EndDraft.kind, body: { draftId: draft.draftId, reason: 'day closed' as const }, key: `${view} ${draft.draftId}` }));
  },
});
