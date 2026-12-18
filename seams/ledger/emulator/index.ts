import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { LEDGER_SCENARIOS, ledger, postingFault, type LedgerAdapter, type LedgerDelivery, type PostingBatch } from '../port/index.ts';

type Scenario = (typeof LEDGER_SCENARIOS)[number];

interface DeliveredBatch {
  readonly idempotencyKey: string;
  readonly batch: PostingBatch;
  readonly delivery: LedgerDelivery;
}

export interface LedgerEmulator extends LedgerAdapter, EmulatorControls<Scenario, DeliveredBatch> {
  state(): LedgerEmulatorState;
}

export interface LedgerEmulatorState {
  readonly scenario: Scenario;
  readonly delivered: readonly DeliveredBatch[];
}

const FAILURES: Readonly<Record<Exclude<Scenario, 'file-made' | 'posted'>, LedgerDelivery>> = {
  refused: { status: 'not delivered', reason: 'book refused' },
  down: { status: 'not delivered', reason: 'book down' },
  'not-configured': { status: 'not delivered', reason: 'not configured' },
};

/**
 * Scripted per scenario: `file-made` and `posted` keep the batch and answer
 * with its document numbers, a repeated idempotency key answering as the
 * first time; the others keep nothing. A batch with a posting that would not
 * import throws, as every adapter does. `observed()` lists the batches kept,
 * so a check reads the lines a book would have received.
 */
export function ledgerEmulator(restored?: LedgerEmulatorState): LedgerEmulator {
  let scenario: Scenario = restored?.scenario ?? 'file-made';
  let delivered: DeliveredBatch[] = [...(restored?.delivered ?? [])];
  return {
    deliver(batch, idempotencyKey) {
      for (const posting of batch.postings) {
        const fault = postingFault(posting);
        if (fault !== null) return Promise.reject(new Error(`ledger: ${fault}`));
      }
      const seen = delivered.find((kept) => kept.idempotencyKey === idempotencyKey);
      if (seen !== undefined) return Promise.resolve(seen.delivery);
      if (scenario !== 'file-made' && scenario !== 'posted') return Promise.resolve(FAILURES[scenario]);
      const documentNumbers = batch.postings.map((posting) => posting.documentNumber);
      const delivery: LedgerDelivery = scenario === 'posted' ? { status: 'posted', documentNumbers } : { status: 'file made', documentNumbers };
      delivered.push({ idempotencyKey, batch, delivery });
      return Promise.resolve(delivery);
    },
    arm(armed) {
      if (!(LEDGER_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the ledger emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...delivered],
    state: () => ({ scenario, delivered: [...delivered] }),
    reset() {
      scenario = 'file-made';
      delivered = [];
    },
  };
}

export const emulator = defineEmulator({
  seam: ledger,
  create: (restored?: LedgerEmulatorState) => ledgerEmulator(restored),
  state: (emulator: LedgerEmulator) => emulator.state(),
});
