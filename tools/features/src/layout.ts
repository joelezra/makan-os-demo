import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * The layout (../layout.json), parsed once at the boundary: the only code
 * that knows where features and seams live. gen.ts, check.ts and
 * tools/boundaries/rules.ts ask it; none of them spells such a path itself.
 */
const Compose = z.strictObject({
  /** The generated file, repo-relative. */
  file: z.string(),
  /** The entry each unit's surface folder offers the shell. */
  entry: z.string(),
  /** The entry's named export the shell reads. */
  export: z.string(),
  /** The array the generated file exports. */
  into: z.string(),
  type: z.string(),
  typeFrom: z.string(),
  /**
   * Typed as `readonly <type>[]` rather than its literal tuple: for a shell
   * that reads no unit's own type and whose tuple outgrows what tsc can
   * write to a declaration file (TS7056).
   */
  widen: z.literal(true).optional(),
  namesInto: z.string().optional(),
});

const Surface = z.strictObject({
  project: z.string(),
  /** The project of the surface's tests/ folder, when it is not `project`. */
  testProject: z.string().optional(),
  /** Every file of the surface is test code (the e2e journeys): it may use its shell's devDependencies. */
  testOnly: z.boolean().optional(),
  /** File patterns inside <root>/<unit>/<surface>/ that code elsewhere may import (`*` is one path segment). */
  entries: z.array(z.string()),
  /** The other surfaces of the same root this one may import, through their entries. */
  mayImport: z.array(z.string()),
  /** The generated files that compose this surface of every unit into a shell (most surfaces one, none or two). */
  compose: z.array(Compose).optional(),
  /** Files other than code the surface may hold, as patterns inside <root>/<unit>/<surface>/ (`*` is one path segment): station's images and JSON. Any other non-code file is stray (F01). */
  assets: z.array(z.string()).optional(),
});

const Root = z.strictObject({
  /** What one folder of the root is: a feature, a seam. */
  unit: z.string(),
  name: z.string(),
  /** A folder the shells compile like any unit but never register. */
  template: z.string().optional(),
  rootFiles: z.array(z.string()),
  /** Files a unit folder holds beside its surface folders. */
  files: z.array(z.string()),
  surfaces: z.record(z.string(), Surface),
});

const LayoutFile = z.strictObject({
  '//': z.string(),
  testDir: z.string(),
  /** Folders of files that look like code but are fixtures (the probe tree): `features check` reads none of them. */
  fixtures: z.array(z.string()),
  roots: z.record(z.string(), Root),
});

export type Compose = z.infer<typeof Compose>;
export type Surface = z.infer<typeof Surface>;
export type Root = z.infer<typeof Root>;
export type Layout = z.infer<typeof LayoutFile>;

function load(): Layout {
  const parsed = LayoutFile.parse(JSON.parse(readFileSync(new URL('../layout.json', import.meta.url), 'utf8')));
  for (const [rootName, root] of Object.entries(parsed.roots)) {
    for (const [name, surface] of Object.entries(root.surfaces)) {
      const unknown = surface.mayImport.filter((other) => !(other in root.surfaces) || other === name);
      if (unknown.length > 0) throw new Error(`layout.json: ${rootName}/${name} may import ${unknown.join(', ')}, which is not another surface of ${rootName}`);
    }
  }
  return parsed;
}

export const layout: Layout = load();

/** Where a repo-relative path sits. A `stray` is a finding (F01), never a silent skip. */
export type Placement =
  | { readonly kind: 'surface'; readonly root: string; readonly unit: string; readonly surface: string; readonly test: boolean }
  | { readonly kind: 'unit-file'; readonly root: string; readonly unit: string }
  | { readonly kind: 'root-file'; readonly root: string }
  | { readonly kind: 'stray'; readonly root: string; readonly reason: string }
  | { readonly kind: 'outside' };

const CODE = /\.(c|m)?tsx?$/;
/** A layout.json pattern: `*` is one path segment, everything else literal. */
const globRegex = (pattern: string): RegExp => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]+')}$`);

export function placementOf(path: string): Placement {
  const [rootName = '', unit, part, ...rest] = path.split('/');
  const root = layout.roots[rootName];
  if (root === undefined || unit === undefined) return { kind: 'outside' };
  const stray = (reason: string): Placement => ({ kind: 'stray', root: rootName, reason });
  if (part === undefined) return root.rootFiles.includes(unit) ? { kind: 'root-file', root: rootName } : stray(`'${unit}' is not a ${root.unit} folder`);
  if (unit !== root.template && !new RegExp(root.name).test(unit)) return stray(`'${unit}' is not a ${root.unit} name (${root.name})`);
  if (rest.length === 0) {
    if (root.files.includes(part)) return { kind: 'unit-file', root: rootName, unit };
    return stray(`a ${root.unit} folder holds surface folders${root.files.length > 0 ? ` and ${root.files.join(', ')}` : ''}, not '${part}'`);
  }
  const surface = root.surfaces[part];
  if (surface === undefined) return stray(`'${part}' is not a ${root.unit} surface (${Object.keys(root.surfaces).join(', ')})`);
  const inside = rest.join('/');
  if (!CODE.test(inside) && !(surface.assets ?? []).some((pattern) => globRegex(pattern).test(inside))) {
    return stray(`'${inside}' is neither code nor an asset layout.json lets ${part} hold (${(surface.assets ?? []).join(', ') || 'none'})`);
  }
  return { kind: 'surface', root: rootName, unit, surface: part, test: rest.length > 1 && rest[0] === layout.testDir };
}

/** The registered units of a root (features, seams): every folder but the template, sorted, so registration order is folder order. */
export function unitNames(rootName: string, files: readonly string[]): readonly string[] {
  const template = layout.roots[rootName]?.template;
  const names = new Set<string>();
  for (const file of files) {
    const placed = placementOf(file);
    if ((placed.kind === 'surface' || placed.kind === 'unit-file') && placed.root === rootName && placed.unit !== template) names.add(placed.unit);
  }
  return [...names].sort();
}

/** The project that compiles a file of a root's surface, by layout.json. */
export function projectOf(rootName: string, surface: string, test: boolean): string {
  const found = layout.roots[rootName]?.surfaces[surface];
  if (found === undefined) throw new Error(`no surface ${rootName}/${surface}`);
  return test ? (found.testProject ?? found.project) : found.project;
}
