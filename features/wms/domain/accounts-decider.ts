import { accept, deciderFor, refuse, row } from '@makan/contracts';
import { legalEntities } from '../../organisation/domain/index.ts';
import { CostingMethod, CostingMethodSet, LedgerAccountsSet } from './accounts.ts';
import type { declared } from './manifest.ts';

const { on } = deciderFor<typeof declared>();

/** The accounts handlers (wms.md 7.3, 7.8): owner-only settings, each judging its refusals in the order the manifest declares them. */
export const accountsDecider = {
  'set costing method': on('set costing method', {
    load: () => ({}),
    decide(_state, command) {
      const offered = CostingMethod.safeParse(command.body.method);
      if (!offered.success) return refuse('costing method not offered', { method: command.body.method });
      return accept([CostingMethodSet.emit({ method: offered.data }, {})]);
    },
  }),

  'set ledger accounts': on('set ledger accounts', {
    load: (command) => ({ legalEntity: row(legalEntities, command.body.legalEntityId) }),
    decide(state, command) {
      const { legalEntityId, accounts } = command.body;
      if (state.legalEntity === undefined) return refuse('unknown legal entity', { legalEntityId });
      return accept([LedgerAccountsSet.emit({ legalEntityId, accounts }, {})]);
    },
  }),
};
