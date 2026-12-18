import type { Language } from '@makan/contracts/client';
import { Fact, Fill, LanguageProvider, NoticeHero, Panel, StaffNote, StationFrame, useShellWords } from './kit/index.ts';
import type { StationBinding } from './runtime/binding.ts';
import type { SyncState } from './runtime/sync.ts';

/** The states in which station sync keeps a kiosk from selling. */
export type StoppedBySync = Exclude<SyncState, 'ready'>;

const TONE = { 'getting ready': 'info', 'set up': 'info', replaced: 'alert', 'update app': 'alert' } as const satisfies Record<StoppedBySync, 'alert' | 'info'>;

const STAFF_LINE = { 'getting ready': 'syncGettingReady', 'set up': 'syncSetUp', replaced: 'syncReplaced', 'update app': 'syncUpdateApp' } as const satisfies Record<StoppedBySync, string>;

/**
 * What a kiosk shows while station sync keeps it from selling (fnb-pos
 * docs/spec/station-sync.md 1.4, 1.6, 2): the diner is sent to another kiosk
 * or the staff, the staff read one plain line of what to do; the cause goes to
 * the log, never to the screen. Shown by the app's entry until the next sync turn
 * says the kiosk may sell.
 */
export function SyncScreen({ binding, state, language }: { readonly binding: StationBinding; readonly state: StoppedBySync; readonly language?: Language }) {
  return (
    <LanguageProvider {...(language !== undefined && { initial: language })}>
      <StationFrame trading={binding.trading}>
        <Stopped binding={binding} state={state} />
      </StationFrame>
    </LanguageProvider>
  );
}

function Stopped({ binding, state }: { readonly binding: StationBinding; readonly state: StoppedBySync }) {
  const word = useShellWords();
  return (
    <Fill testID={`sync-${state.replace(' ', '-')}`}>
      <NoticeHero title={word('unavailableTitle')} lead={word('unavailableCustomer')}>
        <StaffNote tone={TONE[state]} title={word('diskFullStaff')} lines={[word(STAFF_LINE[state]), word('syncOpensItself')]} />
      </NoticeHero>
      <Panel label={word('station')}>
        <Fact label={word('outlet')} value={binding.outletName} />
        <Fact label={word('station')} value={binding.stationName} />
      </Panel>
    </Fill>
  );
}
