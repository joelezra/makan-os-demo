import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { template, templateTraits, type TEMPLATE_SCENARIOS, type TemplateAdapter, type TemplateOutcome } from '../port/index.ts';

type Scenario = (typeof TEMPLATE_SCENARIOS)[number];

export interface TemplateEmulatorState {
  readonly scenario: Scenario;
  readonly done: readonly string[];
}

export interface TemplateEmulator extends TemplateAdapter, EmulatorControls<Scenario, { readonly key: string }> {
  state(): TemplateEmulatorState;
}

/** What each scenario answers, and whether it carries the request out. A scenario the port declares and this record lacks fails tsc. */
const SCRIPTS: Readonly<Record<Scenario, { readonly outcome: TemplateOutcome; readonly acts: boolean }>> = {
  done: { outcome: 'done', acts: true },
  busy: { outcome: 'busy', acts: false },
  offline: { outcome: 'offline', acts: false },
};

/** The device with no hardware: it keeps the key of every request it carried out, and plays each scenario of the port. */
export function templateEmulator(restored?: TemplateEmulatorState): TemplateEmulator {
  let scenario: Scenario = restored?.scenario ?? 'done';
  let done: string[] = [...(restored?.done ?? [])];
  return {
    send(_request, idempotencyKey) {
      const script = SCRIPTS[scenario];
      if (script.acts && !done.includes(idempotencyKey)) done.push(idempotencyKey);
      return Promise.resolve(script.outcome);
    },
    probe: () => Promise.resolve(scenario === 'offline' ? 'disconnected' : 'connected'),
    arm(armed) {
      if (!Object.hasOwn(SCRIPTS, armed)) throw new Error(`the ${template.name} emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => done.map((key) => ({ key })),
    state: () => ({ scenario, done: [...done] }),
    reset() {
      scenario = 'done';
      done = [];
    },
  };
}

export const emulator = defineEmulator({
  seam: template,
  traits: templateTraits,
  create: (restored?: TemplateEmulatorState) => templateEmulator(restored),
  state: (emulator: TemplateEmulator) => emulator.state(),
});
