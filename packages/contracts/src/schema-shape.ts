import type { ZodType } from 'zod';
import { isPersonalSchema } from './personal.ts';

/**
 * What a zod schema says about its fields, read once for every reader that
 * derives a surface from a schema: the CLI's flags (CLI standard s2), the HTTP
 * query string of a `show`, and `pnpm features check` (no personal field in an
 * event payload or a projection row, T05). Pure; reads the schema's
 * definition (`_zod.def`), which zod 4 publishes for this purpose.
 *
 * Wrappers are seen through: optional and default make a field optional,
 * a transform is read by its input, a brand or a refinement changes nothing,
 * and a union of numbers is a number.
 * A field is personal when any wrapper on its way down carries `personal()`.
 */
export type FieldType = 'string' | 'number' | 'boolean' | 'enum' | 'object' | 'array' | 'other';

export interface FieldShape {
  readonly type: FieldType;
  /** The input may leave it out. */
  readonly optional: boolean;
  readonly personal: boolean;
  /** Enum and literal values, as strings. */
  readonly values?: readonly string[];
  /** A literal's values as declared (`z.literal(false)` holds `false`), each the value its string in `values` stands for. */
  readonly literals?: readonly unknown[];
  /** An array's element type. */
  readonly element?: FieldType;
}

interface Def {
  readonly type: string;
  readonly innerType?: ZodType;
  readonly in?: ZodType;
  readonly getter?: () => ZodType;
  readonly shape?: Readonly<Record<string, ZodType>>;
  readonly element?: ZodType;
  readonly options?: readonly ZodType[];
  readonly valueType?: ZodType;
  readonly entries?: Readonly<Record<string, string | number>>;
  readonly values?: readonly unknown[];
}

const defOf = (schema: ZodType): Def => schema._zod.def;

const OPTIONAL_WRAPPERS = new Set(['optional', 'default', 'prefault']);
const SEE_THROUGH = new Set(['nullable', 'readonly', 'catch', 'nonoptional', ...OPTIONAL_WRAPPERS]);
const ACCEPTS_NOTHING = new Set(['void', 'undefined', 'unknown', 'any']);

/** Follow wrappers down to the schema that decides the type, noting optional and personal on the way. */
function unwrap(schema: ZodType): { base: ZodType; optional: boolean; personal: boolean; lazies: readonly ZodType[] } {
  let current = schema;
  let optional = false;
  let personal = false;
  const lazies: ZodType[] = [];
  for (;;) {
    personal ||= isPersonalSchema(current);
    const def = defOf(current);
    if (OPTIONAL_WRAPPERS.has(def.type)) optional = true;
    if (def.type === 'nonoptional') optional = false;
    if (def.type === 'lazy') lazies.push(current);
    const next = SEE_THROUGH.has(def.type) ? def.innerType : def.type === 'pipe' ? def.in : def.type === 'lazy' ? def.getter?.() : undefined;
    if (next === undefined) return { base: current, optional, personal, lazies };
    current = next;
  }
}

export function shapeOf(schema: ZodType): FieldShape {
  const { base, optional, personal } = unwrap(schema);
  const def = defOf(base);
  const shape = (type: FieldType, values?: readonly string[]): FieldShape =>
    values === undefined ? { type, optional: optional || ACCEPTS_NOTHING.has(def.type), personal } : { type, optional, personal, values };
  switch (def.type) {
    case 'string':
    case 'number':
    case 'boolean':
    case 'object':
      return shape(def.type);
    case 'array':
      return { ...shape('array'), ...(def.element !== undefined && { element: shapeOf(def.element).type }) };
    case 'enum':
      return shape('enum', Object.values(def.entries ?? {}).map(String));
    case 'literal':
      return { ...shape('enum', (def.values ?? []).map(String)), literals: def.values ?? [] };
    case 'union':
      // A sequence or 0 (a stream that wrote nothing) is one number to a caller.
      return (def.options ?? []).every(isNumeric) ? shape('number') : shape('other');
    default:
      return shape('other');
  }
}

function isNumeric(option: ZodType): boolean {
  const shape = shapeOf(option);
  return shape.type === 'number' || (shape.literals !== undefined && shape.literals.every((value) => typeof value === 'number'));
}

/** The fields of an object schema, in declaration order; undefined when the schema is not an object. */
export function objectFields(schema: ZodType): ReadonlyMap<string, FieldShape> | undefined {
  const { shape } = defOf(unwrap(schema).base);
  if (shape === undefined) return undefined;
  return new Map(Object.entries(shape).map(([name, field]) => [name, shapeOf(field)]));
}

/**
 * Every path at which the schema holds a personal field: `a.b` in objects,
 * `list[]` in arrays, `either|0` in a union's first option, `byKey{}` for a
 * record's values. Empty when the schema holds none. A schema that holds
 * itself (a rule of rules) is walked once per branch.
 */
export function personalPaths(schema: ZodType, path = '', within: ReadonlySet<ZodType> = new Set()): readonly string[] {
  const { base, personal, lazies } = unwrap(schema);
  if (personal) return [path];
  if (lazies.some((lazy) => within.has(lazy))) return [];
  const inner = new Set([...within, ...lazies]);
  const def = defOf(base);
  const join = (part: string) => (path === '' ? part : `${path}.${part}`);
  switch (def.type) {
    case 'object':
      return Object.entries(def.shape ?? {}).flatMap(([name, field]) => personalPaths(field, join(name), inner));
    case 'array':
      return def.element ? personalPaths(def.element, `${path}[]`, inner) : [];
    case 'union':
      return (def.options ?? []).flatMap((option, index) => personalPaths(option, `${path}|${String(index)}`, inner));
    case 'record':
      return def.valueType ? personalPaths(def.valueType, `${path}{}`, inner) : [];
    default:
      return [];
  }
}
