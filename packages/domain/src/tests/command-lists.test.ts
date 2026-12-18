import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { registry } from '@makan/domain';

/**
 * Every list a command takes has a longest length, at every depth, and every
 * map a closed set of keys: a body is parsed element by element, so a list
 * with no bound costs work and issues in proportion to what the caller sends.
 * Read through zod's own JSON Schema of each command's input: an array is
 * bounded when it carries `maxItems`, a map when its keys are an enum.
 */
type Json = { readonly [key: string]: unknown };

function unbounded(node: unknown, path: string): string[] {
  if (Array.isArray(node)) return node.flatMap((item, i) => unbounded(item, `${path}[${String(i)}]`));
  if (typeof node !== 'object' || node === null) return [];
  const schema = node as Json;
  const here: string[] = [];
  if (schema['type'] === 'array' && schema['maxItems'] === undefined && schema['prefixItems'] === undefined) here.push(`${path}: a list with no maxItems`);
  const extra = schema['additionalProperties'];
  if (typeof extra === 'object' && extra !== null && (schema['propertyNames'] as Json | undefined)?.['enum'] === undefined) here.push(`${path}: a map with open keys`);
  return [...here, ...Object.entries(schema).flatMap(([key, value]) => unbounded(value, key === 'properties' ? path : `${path}.${key}`))];
}

describe('command lists', () => {
  it('every list in a command body has a longest length, and every map closed keys', () => {
    const found = registry.features.flatMap((feature) =>
      Object.entries(feature.commands).flatMap(([kind, entry]) =>
        unbounded(z.toJSONSchema(entry.command.schema, { io: 'input', unrepresentable: 'any', reused: 'inline' }), `${feature.name}/${kind}`),
      ),
    );
    expect(found).toEqual([]);
  });

  it('notices a list with no bound, nested or not', () => {
    const schema = z.object({ ids: z.array(z.string()).max(5), rows: z.array(z.object({ tags: z.array(z.string()) })).max(5), by: z.record(z.string(), z.number()) });
    expect(unbounded(z.toJSONSchema(schema, { io: 'input' }), 'probe')).toEqual([
      'probe.rows.items.tags: a list with no maxItems',
      'probe.by: a map with open keys',
    ]);
  });
});
