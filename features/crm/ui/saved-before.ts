import type { WireOutcome } from '@makan/command-center/kit';

/**
 * A make (a new campaign, a new voucher) pressed again after its answer was lost, with the form changed since. Its ids are kept
 * until it is made, so a lost answer never makes a second one; the cloud answers another body under a kept id invalid, as the
 * first send is what it kept. The form then drops its ids and says the make was saved before the change.
 */
export class SavedBefore extends Error {}

/** Whether a command's answer says its id holds another body: the first send, which the cloud kept. */
export const savedBefore = (outcome: WireOutcome): boolean => outcome.outcome === 'invalid' && outcome.issues.some((issue) => issue.path === 'commandId');
