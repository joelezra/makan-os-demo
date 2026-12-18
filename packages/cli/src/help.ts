import { cliName, type AnyFeature, type Registry } from '@makan/contracts';
import { flagsOf, kebabCase } from './flags.ts';

/** `pos --help --json`: the whole tree as data, for the snapshot and for agent tool generation. */
export interface HelpTree {
  readonly v: 1;
  readonly features: readonly {
    readonly name: string;
    readonly commands: readonly { readonly name: string; readonly intent: string; readonly flags: readonly FlagSpec[]; readonly actorKinds: readonly string[]; readonly staffRoles: readonly string[]; readonly emits: readonly string[]; readonly refuses: readonly string[] }[];
    readonly shows: readonly { readonly name: string; readonly intent: string; readonly flags: readonly FlagSpec[] }[];
    readonly drills: readonly { readonly name: string; readonly seam: string; readonly scenarios: readonly string[] }[];
  }[];
}
export interface FlagSpec {
  readonly name: string;
  readonly type: 'string' | 'number' | 'boolean' | 'enum' | 'list' | 'file';
  readonly required: boolean;
  readonly values?: readonly string[];
  /** The field is personal: the human output masks it; agent tool descriptions say so. */
  readonly personal: boolean;
}

export function helpTree(registry: Registry): HelpTree {
  return {
    v: 1,
    features: sortedBy(registry.features, (f) => f.name).map((feature) => ({
      name: feature.name,
      commands: sortedBy(Object.entries(feature.commands), ([kind]) => cliName(kind)).map(([kind, entry]) => ({
        name: cliName(kind),
        intent: entry.command.intent,
        flags: [...typedFlags(feature, kind, entry.command.schema), ...bearerFlags(feature, kind)],
        actorKinds: [...entry.command.actorKinds],
        staffRoles: entry.command.actorKinds.includes('staff') ? [...entry.command.staff.roles] : [],
        emits: [...entry.emits],
        refuses: [...entry.refuses],
      })),
      shows: sortedBy(feature.projections, (p) => p.name).map((p) => ({ name: p.name, intent: p.intent, flags: flagsOf(p.query) })),
      drills: sortedBy(feature.processes, (p) => p.name).flatMap((p) => (p.seam === null ? [] : [{ name: p.name, seam: p.seam.name, scenarios: [...p.seam.scenarios] }])),
    })),
  };
}

/**
 * Bearer codes (kit/bearer-code.ts): the fields of a command the cloud fills, nobody's to type, the mint whose codes
 * go to `--codes-to`, and the scan (`resolve`) whose code `--code-from` reads from that file on the emulator.
 */
export function bearerCodesOf(feature: AnyFeature, kind: string) {
  const mint = feature.bearerCodes?.mint?.find((declared) => declared.command.kind === kind);
  const scan = feature.bearerCodes?.resolve?.find((declared) => declared.command.kind === kind);
  const sealed = [mint?.into, scan?.into].filter((field) => field !== undefined);
  return { mint, scan, sealed };
}

/** The flags a bearer-code command takes beside its fields: where minted codes go, and where a scanned code is read from. */
export function bearerFlags(feature: AnyFeature, kind: string): FlagSpec[] {
  const { mint, scan } = bearerCodesOf(feature, kind);
  const flag = (name: string) => ({ name, type: 'string', required: false, personal: false }) as const;
  return [...(mint === undefined ? [] : [flag('codes-to')]), ...(scan === undefined ? [] : [flag('code-from'), flag('serial')])];
}

/** A command's fields offered as flags: every one but a sealed field. */
export function typedFlags(feature: AnyFeature, kind: string, schema: Parameters<typeof flagsOf>[0]): FlagSpec[] {
  const hidden = new Set(bearerCodesOf(feature, kind).sealed.map(kebabCase));
  return flagsOf(schema).filter((flag) => !hidden.has(flag.name));
}

function sortedBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...items].sort((a, b) => key(a).localeCompare(key(b)));
}
