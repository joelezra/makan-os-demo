import { useDemoTerminalArm } from '@makan/station/kit';

/**
 * Demo panel only: how the emulated card terminal answers every sale from
 * now on, card and QR alike (the QR is paid on the terminal). The station
 * runs the real card charge against the emulator; this only arms it. No
 * payment is taken, and a station with a real terminal has none of this.
 */
export const DEMO_TERMINAL_ANSWERS = [
  { scenario: 'approve', label: 'Approve' },
  { scenario: 'wallet-approve', label: 'Wallet paid' },
  { scenario: 'decline', label: 'Decline' },
  { scenario: 'card-not-presented', label: 'Nothing presented' },
  { scenario: 'timeout', label: 'No answer' },
  { scenario: 'terminal-offline', label: 'Bank no answer' },
  { scenario: 'amount-differs', label: 'Approves RM0.15 less' },
  { scenario: 'late-answer-after-abandon', label: 'Answers late' },
  { scenario: 'late-decline', label: 'Declines late' },
  { scenario: 'wallet-shown', label: 'QR shown, gave up' },
  { scenario: 'late-no-card', label: 'No card, late' },
  { scenario: 'late-amount-differs', label: 'Approves less, late' },
] as const;

export type DemoTerminalAnswer = (typeof DEMO_TERMINAL_ANSWERS)[number]['scenario'];

/** The answer the emulated terminal is armed with (approve until one is picked), and setting it; undefined on a station with a real terminal. */
export function useDemoTerminal() {
  const terminal = useDemoTerminalArm();
  if (terminal === undefined) return undefined;
  return {
    chosen: DEMO_TERMINAL_ANSWERS.find(({ scenario }) => scenario === terminal.armed)?.scenario,
    choose: (scenario: DemoTerminalAnswer) => {
      terminal.arm(scenario);
    },
  };
}
