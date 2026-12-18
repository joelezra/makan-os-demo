import { defineEmulator, type EmulatorControls } from '@makan/contracts';
import { PERSONALISE_SCENARIOS, chooseByRules, personalise, type PersonaliseAdapter, type PersonaliseChoice, type PersonaliseRequest } from '../port/index.ts';

type Scenario = (typeof PERSONALISE_SCENARIOS)[number];

interface PersonaliseCall {
  readonly request: PersonaliseRequest;
  readonly choice: PersonaliseChoice | null;
}

export interface PersonaliseEmulator extends PersonaliseAdapter, EmulatorControls<Scenario, PersonaliseCall> {
  state(): PersonaliseEmulatorState;
}

export interface PersonaliseEmulatorState {
  readonly scenario: Scenario;
}

export function personaliseEmulator(restored?: PersonaliseEmulatorState): PersonaliseEmulator {
  let scenario: Scenario = restored?.scenario ?? 'rules';
  let calls: PersonaliseCall[] = [];
  return {
    choose(request) {
      if (scenario === 'policy-down') {
        calls.push({ request, choice: null });
        return Promise.reject(new Error('the personalise policy is down'));
      }
      const choice = chooseByRules(request);
      calls.push({ request, choice });
      return Promise.resolve(choice);
    },
    arm(armed) {
      if (!(PERSONALISE_SCENARIOS as readonly string[]).includes(armed)) throw new Error(`the personalise emulator has no script for '${armed}'`);
      scenario = armed;
    },
    observed: () => [...calls],
    state: () => ({ scenario }),
    reset() {
      scenario = 'rules';
      calls = [];
    },
  };
}

export const emulator = defineEmulator({
  seam: personalise,
  create: (restored?: PersonaliseEmulatorState) => personaliseEmulator(restored),
  state: (emulator: PersonaliseEmulator) => emulator.state(),
});
