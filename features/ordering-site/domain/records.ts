import { z } from 'zod';
import { Phone, defineRecord } from '@makan/contracts';
import { DisplayName } from './commands.ts';

/**
 * The ordering site's personal record, outside the log (the rule CRM's phone
 * challenge follows): the log names a diner by id only. Keyed by the diner's
 * id; written by `start online draft` (and, for a group order, `join online
 * draft`, #169). Its last write is at the draft's close, so it is swept 30
 * days after (design 3.2).
 */
export const dinerDetails = defineRecord({
  name: 'diner details',
  intent: "A diner's display name and, once given, phone: what the draft and the kitchen's slip show and the counter calls. Personal; outside the log; swept 30 days after its last write.",
  schema: z.object({ displayName: DisplayName, phone: Phone.nullable() }),
  identity: [],
  retention: { kind: 'expires', hoursAfterLastWrite: 30 * 24 },
});

export const records = [dinerDetails] as const;
