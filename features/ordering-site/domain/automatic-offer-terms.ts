import { z } from 'zod';
import { GROUP_ROW, RecordId, defineProjection } from '@makan/contracts';
import { AutomaticOfferPublished, AutomaticTerms, OfferArchived } from '../../crm/domain/index.ts';

/** One automatic offer the lock decides on: the offer at its current revision, its name and its whole terms. */
export const AutomaticOfferTermsEntry = z.object({ offer: z.object({ offerId: RecordId, revision: z.number().int().min(1) }), name: z.string().min(1).max(80), terms: AutomaticTerms });

/**
 * The group's automatic offers not archived, in one row: what `start share
 * payment` hands the offer engine, which needs every live offer at once (a
 * decider reads rows by key, and crm keeps one row per offer). Their limits
 * and control groups are the owner's, so only the cloud reads it.
 */
export const automaticOfferTerms = defineProjection({
  name: 'automatic-offer-terms',
  intent: "The group's automatic offers not archived, each at its current revision with its whole terms: what the lock prices an online order with.",
  consumes: [AutomaticOfferPublished, OfferArchived],
  row: z.object({ offers: z.array(AutomaticOfferTermsEntry).max(500) }),
  keyOf: (event) => (event.kind === OfferArchived.kind && event.payload.automatic !== true ? null : GROUP_ROW),
  apply: (row, event) => {
    const others = (row?.offers ?? []).filter((entry) => entry.offer.offerId !== event.payload.offerId);
    if (event.kind === OfferArchived.kind) return { offers: others };
    const { offerId, revision, name, terms } = event.payload;
    return { offers: [...others, { offer: { offerId, revision }, name, terms }] };
  },
});
