import { BigNumber, KioskButton, Popup, useShellWords } from './kit/index.ts';

/** station-order.idle-ends: over an open order left without input, the kiosk asks the diner to continue and counts down the seconds before the order ends; any input keeps it. */
export function IdlePrompt({ seconds, onContinue }: { readonly seconds: number; readonly onContinue: () => void }) {
  const word = useShellWords();
  return (
    <Popup testID="idle-prompt" title={word('idleAsk')} onClose={onContinue} foot={<KioskButton testID="idle-continue" primary label={word('idleContinue')} onPress={onContinue} />}>
      <BigNumber testID="idle-countdown" label={word('idleEndsIn')} value={String(seconds)} />
    </Popup>
  );
}
