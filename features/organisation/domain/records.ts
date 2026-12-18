import { z } from 'zod';
import { defineRecord } from '@makan/contracts';
import { BusinessDate, ContactNumber } from './commands.ts';

const PhoneVersion = z.object({ from: BusinessDate, phone: ContactNumber });

export const legalEntityPhone = defineRecord({
  name: 'legal entity phone',
  intent: "A legal entity's contact numbers, each from the business day it applies to. Personal (often a director's own mobile); outside the log; erasable.",
  schema: z.object({ phone: ContactNumber, versions: z.array(PhoneVersion).min(1) }),
  identity: [],
  retention: { kind: 'until erased', keepIdentityKeyOnErasure: false },
});
export type LegalEntityPhoneRecord = typeof legalEntityPhone;

export const records = [legalEntityPhone] as const;
