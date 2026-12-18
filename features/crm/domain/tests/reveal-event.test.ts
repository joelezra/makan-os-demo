import { describe, expect, it } from 'vitest';
import { z, type ZodType } from 'zod';
import { MemberDetailsRevealed, MemberPhoneRevealed, events } from '../events.ts';

/**
 * The PDPA trail of `reveal member details` names members, so it must never
 * also say what they were matched on: a gender, race, year of birth or
 * birthday month beside the ids would put each named member's value in the
 * log, which backups and the nightly export copy (Mods on, review of #116).
 */
const DETAIL_FIELDS = ['gender', 'race', 'yearOfBirth', 'bornFrom', 'bornUntil', 'birthMonth', 'birthday', 'filter'] as const;
const id = '0192a1b2-0000-7000-8000-000000000001';

/** Every field name a payload schema declares, at any depth (objects, arrays, optional and nullable wrappers). */
function fieldNames(schema: ZodType): readonly string[] {
  if (schema instanceof z.ZodObject) return Object.entries(schema.shape as Record<string, ZodType>).flatMap(([name, field]) => [name, ...fieldNames(field)]);
  if (schema instanceof z.ZodArray) return fieldNames(schema.element as ZodType);
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault) return fieldNames(schema.unwrap() as ZodType);
  if (schema instanceof z.ZodUnion || schema instanceof z.ZodDiscriminatedUnion) return (schema.options as readonly ZodType[]).flatMap(fieldNames);
  return [];
}

/** The member detail fields an event declares beside a member id, as `kind: field`. */
function pairingOf(kind: string, payload: ZodType): readonly string[] {
  const names = fieldNames(payload);
  if (!names.some((name) => name === 'memberIds' || name === 'memberId')) return [];
  return names.filter((name) => (DETAIL_FIELDS as readonly string[]).includes(name)).map((name) => `${kind}: ${name}`);
}

describe('member details revealed', () => {
  it('records why, how many and which members, and groups a filter\'s pages by its reveal id', () => {
    expect(MemberDetailsRevealed.payload.parse({ purpose: 'page', memberIds: [id], count: 1 })).toEqual({ purpose: 'page', memberIds: [id], count: 1 });
    const revealId = '0192a1b2-0000-7000-8000-0000000f17e1';
    expect(MemberDetailsRevealed.payload.parse({ purpose: 'filter', memberIds: [id], count: 1, revealId, last: true })).toEqual({ purpose: 'filter', memberIds: [id], count: 1, revealId, last: true });
  });

  it.each([
    ['the filter', { filter: { gender: 'female' } }],
    ['a gender', { gender: 'female' }],
    ['a year of birth', { yearOfBirth: 1996 }],
    ['a birth year bound', { bornFrom: 1990 }],
    ['a birthday month', { birthMonth: 9 }],
  ])('refuses %s beside the ids, so a decider cannot write one into the log', (_what, extra) => {
    expect(MemberDetailsRevealed.payload.safeParse({ purpose: 'filter', memberIds: [id], count: 1, ...extra }).success).toBe(false);
  });

  it("no crm event that names members also declares a member detail or a filter of them", () => {
    expect(events.flatMap((event) => pairingOf(event.kind, event.payload))).toEqual([]);
  });

  it("member phone revealed holds the member's id only: a phone beside it fails the parse, so a decider cannot write one into the log", () => {
    expect(MemberPhoneRevealed.payload.parse({ memberId: id })).toEqual({ memberId: id });
    expect(MemberPhoneRevealed.payload.safeParse({ memberId: id, phone: '+60123456789' }).success).toBe(false);
  });

  it('the pairing check finds a filter beside the ids, as the first shape of this event had', () => {
    const firstShape = z.object({ purpose: z.string(), memberIds: z.array(z.string()), filter: z.object({ gender: z.string().optional() }).nullable(), count: z.number() });
    expect(pairingOf('member details revealed', firstShape)).toEqual(['member details revealed: filter', 'member details revealed: gender']);
  });
});
