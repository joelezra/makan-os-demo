import { defineStationPort } from '@makan/contracts';
import { cardTerminal, cardTerminalTraits, type CardTerminalAdapter } from './index.ts';

const linkDown = { outcome: 'not sent', why: 'link down' } as const;

/**
 * The card terminal on a station; offline, a terminal that is not there. Every
 * request is not sent (link down), which is provably safe to try again (T7),
 * and it declares no capability, so the product offers nothing it needs.
 */
const offline: CardTerminalAdapter = {
  declared: {
    railBrand: 'none',
    mode: 'test',
    railTimeoutMs: 0,
    cardWaitMs: 0,
    capabilities: { idempotencyKey: false, statusQuery: false, probe: 'link only', void: 'none', refund: 'none', batchClose: 'terminal schedule', eWallet: false, storeAndForward: false },
    matchingKey: undefined,
  },
  charge: () => Promise.resolve(linkDown),
  resolve: () => Promise.resolve(linkDown),
  void: () => Promise.resolve(linkDown),
  hearVoid: () => Promise.resolve(linkDown),
  refund: () => Promise.resolve(linkDown),
  closeBatch: () => Promise.resolve(linkDown),
  probe: () => Promise.resolve({ reachable: false, why: 'no device' }),
};

export const stationPort = defineStationPort({
  seam: cardTerminal,
  traits: cardTerminalTraits,
  offline,
});
