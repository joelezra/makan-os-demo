import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { cliName } from '@makan/contracts';
import { registry } from '@makan/domain';

const ROLES: Readonly<Record<Tier, readonly string[]>> = {
  owner: ['owner'],
  operations: ['owner', 'operations-manager'],
  outlet: ['owner', 'operations-manager', 'outlet-manager'],
  location: ['owner', 'operations-manager', 'outlet-manager', 'warehouse-manager'],
};
const Tier = z.enum(['owner', 'operations', 'outlet', 'location']);
type Tier = z.infer<typeof Tier>;
const GrantTable = z.object({ minimumWeight: z.array(z.string()).length(1), commands: z.record(z.string(), Tier), lists: z.record(z.string(), z.enum(['whole', 'owner'])) });
const { minimumWeight: MINIMUM_WEIGHT, commands: COMMANDS, lists: LISTS } = GrantTable.parse(JSON.parse(readFileSync(join(import.meta.dirname, 'operations-manager-grants.json'), 'utf8')));

const declaredRoles = new Map<string, readonly string[]>(
  registry.features.flatMap((feature) => Object.entries(feature.commands).map(([kind, { command }]): [string, readonly string[]] => [`${feature.name}/${cliName(kind)}`, command.staff.roles])),
);
const declaredReads = new Map<string, string>(
  registry.features.flatMap((feature) =>
    feature.projections.map((projection): [string, string] => {
      const reads: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(projection.staffReads ?? {}));
      const own = reads['operations-manager'];
      const below = reads['outlet-manager'];
      if (own === 'all') return [`${feature.name}/${projection.name}`, 'whole'];
      if (own !== undefined) return [`${feature.name}/${projection.name}`, `declared ${JSON.stringify(own)}`];
      if (below === 'all' || (typeof below === 'object' && below !== null && 'outletField' in below)) return [`${feature.name}/${projection.name}`, 'whole'];
      return [`${feature.name}/${projection.name}`, below === undefined ? 'owner' : 'by key'];
    }),
  ),
);
const rowsOf = (tier: Tier) => Object.entries(COMMANDS).filter(([, held]) => held === tier).map(([route]) => route);
const declaredFor = (routes: readonly string[]) => Object.fromEntries(routes.map((route) => [route, declaredRoles.get(route) ?? 'no such command']));
const expectedFor = (routes: readonly string[], tier: Tier) => Object.fromEntries(routes.map((route) => [route, ROLES[tier]]));

describe('plan 445 step 3: the grant table', () => {
  it('B8: `set minimum weight` admits the owner and the operations manager, and no outlet manager', () => {
    expect(declaredFor(MINIMUM_WEIGHT)).toEqual(expectedFor(MINIMUM_WEIGHT, 'operations'));
  });

  it('B10: the command table holds: 27 commands admit the owner alone, 64 the owner and the operations manager, 22 those two and the outlet manager, and 6 stock movements all four roles at their stock locations', () => {
    expect([rowsOf('owner').length, rowsOf('operations').length, rowsOf('outlet').length, rowsOf('location').length]).toEqual([27, 64, 22, 6]);
    const declared = declaredFor(Object.keys(COMMANDS));
    const expected = Object.fromEntries(Object.entries(COMMANDS).map(([route, tier]) => [route, ROLES[tier]]));
    expect(declared).toEqual(expected);
  });

  it('B11: an operations manager reads every row of 127 lists and nothing of the 10 that are the owner\'s', () => {
    expect(Object.values(LISTS).filter((held) => held === 'whole').length).toBe(127);
    expect(Object.fromEntries(Object.keys(LISTS).map((list) => [list, declaredReads.get(list) ?? 'no such list']))).toEqual(LISTS);
  });
});
