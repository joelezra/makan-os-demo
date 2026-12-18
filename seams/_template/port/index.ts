import { defineSeam, type SeamTraits } from '@makan/contracts';

/**
 * The port: what every adapter of this seam answers, in the station's words,
 * never the hardware's. Pure (rules R02, R05): a type, its scenarios and its
 * traits. `pnpm features new-seam <name>` copies this folder.
 */

/** What the station asks the device to do. */
export interface TemplateRequest {
  readonly text: string;
}

/** What the device answered: `done`, or why it did nothing. */
export type TemplateOutcome = 'done' | 'busy' | 'offline';

export interface TemplateAdapter {
  /** `idempotencyKey` is the event id of the event that asked: a repeat does nothing more and answers as a send would. */
  send(request: TemplateRequest, idempotencyKey: string): Promise<TemplateOutcome>;
  probe(): Promise<'connected' | 'disconnected'>;
}

/** Every state the emulator plays and the contract (tests/contract.ts) holds each adapter to. */
export const TEMPLATE_SCENARIOS = ['done', 'busy', 'offline'] as const;
export const template = defineSeam<TemplateAdapter>()('template', TEMPLATE_SCENARIOS);
/** `pays`: whether a wrong adapter costs money (F16 says so on a live outlet). `runsOn: 'device'`: its real adapters are in device/, composed by packages/station. */
export const templateTraits = { pays: false, runsOn: 'device' } as const satisfies SeamTraits;
