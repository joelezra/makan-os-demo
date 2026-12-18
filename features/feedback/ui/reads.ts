import { reader } from '@makan/command-center/kit';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as feedbackFeature } from '../domain/index.ts';

/** The projections feedback's pages read, typed by each feature's manifest (E13). */
export const feedback = reader<typeof feedbackFeature>('feedback');
export const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);
