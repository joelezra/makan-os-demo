import { readFileSync } from 'node:fs';
import type { ZodType } from 'zod';
import { objectFields } from '@makan/contracts';
import type { FlagSpec } from './help.ts';

/**
 * zod schema -> flags, and flags -> input (CLI standard s2):
 *   string / number / boolean  -> --<kebab(field)> <value>   (a boolean is a bare flag, false when left out)
 *   enum                        -> --<field> <one of>, values listed in --help
 *   optional                    -> not required
 *   array of strings            -> --<field> <a,b,c>, comma-separated
 *   nested object, other array  -> `type: 'file'`: the field comes in `--from <file.json>`, the body's base
 *   branded / transformed       -> the inner type's flag; the schema parses the string
 *   personal()                  -> flag as usual, `personal: true` in the spec
 *
 * The CLI parses with the same schema before anything is sent: a bad input
 * never reaches a target (exit 2). What it sends is the input as given; the
 * target parses it again, as it would any caller's.
 */
export function flagsOf(schema: ZodType): readonly FlagSpec[] {
  const fields = objectFields(schema);
  if (fields === undefined) return [];
  return [...fields].map(([field, shape]) => {
    const type = shape.type === 'array' && shape.element === 'string' ? 'list' : shape.type === 'object' || shape.type === 'array' || shape.type === 'other' ? 'file' : shape.type;
    return { name: kebabCase(field), type, required: !shape.optional && type !== 'boolean', ...(shape.values !== undefined && { values: shape.values }), personal: shape.personal };
  });
}

/**
 * The input for `schema` from parsed flags (keyed by field name, as commander
 * camel-cases `--challenge-id` to `challengeId`) over the JSON object in
 * `fromFile`. Undefined when the schema has no fields and nothing was given.
 */
export function inputFrom(
  schema: ZodType,
  flags: Readonly<Record<string, string | boolean | undefined>>,
  fromFile?: string,
): { ok: true; value: unknown } | { ok: false; issues: readonly { path: string; message: string }[] } {
  const fields = objectFields(schema);
  let input: Record<string, unknown> = {};
  if (fromFile !== undefined) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(fromFile, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, issues: [{ path: '--from', message: `${fromFile} does not hold a JSON object` }] };
      input = { ...(parsed as Record<string, unknown>) };
    } catch (error) {
      return { ok: false, issues: [{ path: '--from', message: `cannot read ${fromFile}: ${error instanceof Error ? error.message : String(error)}` }] };
    }
  }
  const issues: { path: string; message: string }[] = [];
  for (const [field, shape] of fields ?? []) {
    const given = flags[field];
    if (given === undefined) {
      if (shape.type === 'boolean' && !shape.optional && !(field in input)) input[field] = false;
      continue;
    }
    switch (shape.type) {
      case 'number': {
        const value = Number(given);
        if (String(given).trim() === '' || Number.isNaN(value)) issues.push({ path: field, message: `not a number: ${String(given)}` });
        else input[field] = value;
        break;
      }
      case 'boolean':
        input[field] = given === true || given === 'true';
        break;
      case 'string':
        input[field] = String(given);
        break;
      case 'enum':
        // A literal that is not a string (z.literal(false)) is sent as declared, not as the flag's text.
        input[field] = shape.literals?.find((literal) => String(literal) === String(given)) ?? String(given);
        break;
      case 'array':
        if (shape.element === 'string') input[field] = String(given).split(',').map((item) => item.trim()).filter((item) => item !== '');
        break;
      case 'object':
      case 'other':
        break;
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  const value = fields === undefined && Object.keys(input).length === 0 ? undefined : input;
  const parsed = schema.safeParse(value);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join('.'), message: issue.message })) };
  return { ok: true, value };
}

/** `challengeId` -> `challenge-id`. */
export function kebabCase(field: string): string {
  return field.replace(/[A-Z]/g, (upper) => `-${upper.toLowerCase()}`);
}
