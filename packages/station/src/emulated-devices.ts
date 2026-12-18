import { emulators, type Emulators } from '@makan/emulators';

/** How long the emulated card terminal takes to answer a sale. */
const SALE_MS = 4_000;

/**
 * The device emulators an app boots with (the seams its binding runs on an
 * emulator). The card terminal's emulator answers at once (it reads no clock,
 * R07); here a sale takes a few seconds, as a diner tapping a card does, so
 * the waiting screen is seen, and a void waits on the terminal for staff (host
 * menu, then OK: the demo panel's staff button), as the X990 does.
 */
export function emulatedDevices(): Emulators {
  const emulated = emulators();
  const terminal = emulated['card terminal'];
  terminal.voidsWaitForStaff();
  return {
    ...emulated,
    'card terminal': {
      ...terminal,
      // The sale reaches the terminal at once, as a written frame does, and the terminal's card wait counts from then.
      charge: async ({ sent, ...request }: Parameters<typeof terminal.charge>[0]) => {
        if (terminal.reaches()) sent?.();
        await new Promise((resolve) => setTimeout(resolve, SALE_MS));
        return terminal.charge(request);
      },
    },
  };
}
