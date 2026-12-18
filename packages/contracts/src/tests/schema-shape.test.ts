import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DayMonth, Phone, RecordId, objectFields, personal, personalPaths, shapeOf } from '@makan/contracts';

/**
 * What the CLI's flags, the HTTP query string and `features check` (T05) read off
 * a zod schema: one walker, so all three agree on what a field is.
 */
describe('schema shape', () => {
  const body = z.object({
    phone: personal(z.string().trim().transform((raw) => raw.replace(/\s/g, ''))),
    source: z.string().regex(/^[a-z]+$/).brand<'Source'>(),
    challengeId: RecordId,
    limit: z.number().int().min(1).default(100),
    channel: z.enum(['whatsapp', 'sms']).optional(),
    verbose: z.boolean(),
    kind: z.literal('opening'),
    birthday: personal(DayMonth).optional(),
    consent: z.object({ channels: z.object({ sms: z.boolean() }) }),
    tags: z.array(z.string()),
  });

  it('objectFields: one entry per field with its type, whether it may be left out, whether it is personal, and enum values', () => {
    const fields = objectFields(body);
    expect(fields && Object.fromEntries(fields)).toEqual({
      phone: { type: 'string', optional: false, personal: true },
      source: { type: 'string', optional: false, personal: false },
      challengeId: { type: 'string', optional: false, personal: false },
      limit: { type: 'number', optional: true, personal: false },
      channel: { type: 'enum', optional: true, personal: false, values: ['whatsapp', 'sms'] },
      verbose: { type: 'boolean', optional: false, personal: false },
      kind: { type: 'enum', optional: false, personal: false, values: ['opening'], literals: ['opening'] },
      birthday: { type: 'object', optional: true, personal: true },
      consent: { type: 'object', optional: false, personal: false },
      tags: { type: 'array', optional: false, personal: false, element: 'string' },
    });
    expect(objectFields(z.void())).toBeUndefined();
    // A union of numbers is a number (a sequence, or 0 for a stream that wrote nothing); any other union is not a flag.
    expect(shapeOf(z.union([z.number().int().min(1), z.literal(0)]).optional())).toEqual({ type: 'number', optional: true, personal: false });
    expect(shapeOf(z.union([z.number(), z.string()]))).toEqual({ type: 'other', optional: false, personal: false });
    expect(shapeOf(z.void())).toEqual({ type: 'other', optional: true, personal: false });
  });

  it('personalPaths finds a personal field at any depth, through optional, nullable, arrays, unions and records', () => {
    expect(personalPaths(body)).toEqual(['phone', 'birthday']);
    const nested = z.object({
      a: z.object({ b: personal(Phone).nullable() }),
      list: z.array(z.object({ name: personal(z.string()) })),
      either: z.discriminatedUnion('k', [z.object({ k: z.literal('x'), p: personal(z.string()) }), z.object({ k: z.literal('y') })]),
      byKey: z.record(z.string(), personal(z.string())),
    });
    expect(personalPaths(nested)).toEqual(['a.b', 'list[].name', 'either|0.p', 'byKey{}']);
    expect(personalPaths(z.object({ id: RecordId, n: z.number() }))).toEqual([]);
  });

  it('personalPaths walks a schema that holds itself once per branch, and still finds a personal field in it', () => {
    type Rule = { kind: 'leaf' } | { kind: 'all'; rules: Rule[] };
    const Rule: z.ZodType<Rule> = z.lazy(() => z.discriminatedUnion('kind', [z.object({ kind: z.literal('leaf') }), z.object({ kind: z.literal('all'), rules: z.array(Rule) })]));
    expect(personalPaths(z.object({ rule: Rule }))).toEqual([]);
    type Tree = { who: string; children: Tree[] };
    const Tree: z.ZodType<Tree> = z.lazy(() => z.object({ who: personal(z.string()) as unknown as z.ZodString, children: z.array(Tree) }));
    expect(personalPaths(z.object({ tree: Tree }))).toEqual(['tree.who']);
  });
});
