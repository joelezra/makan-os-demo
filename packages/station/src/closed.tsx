import { Fact, Fill, LanguagePills, LanguageProvider, NoticeHero, Panel, StaffNote, StationFrame, Wordmark, useShellWords, type ShellWord } from './kit/index.ts';
import type { StationBinding } from './runtime/binding.ts';

/**
 * Why a station opens no sales, as its staff note says it: its adapter check
 * (F16) failed at boot, it holds a day step it could not keep, or its boot
 * failed (no secure random source), or its store refused to open as this
 * station (it holds another station's or a later series's sales), or its
 * scale is unplugged while no order is open (station-order.scale-out-of-order).
 */
export type Unavailable = 'not set up' | 'day held' | 'not started' | 'store refused' | 'scale down';

/** The staff line for each reason: plain words in the language picked. The runtime's own line (English, engineering) goes to the log only. */
const STAFF_LINE = {
  'not set up': 'notSetUpStaff',
  'day held': 'dayHeldStaff',
  'not started': 'notStartedStaff',
  'store refused': 'storeRefusedStaff',
  'scale down': 'scaleDownStaff',
} as const satisfies Record<Unavailable, ShellWord>;

/**
 * What a station shows instead of its order screens when it cannot open
 * sales: the diner is sent to another station or the staff, and the staff
 * read what to do, in the language picked.
 */
export function StationUnavailable({ binding, reason }: { readonly binding: StationBinding; readonly reason: Unavailable }) {
  const word = useShellWords();
  return (
    <Fill testID="station-unavailable">
      <Wordmark />
      <LanguagePills />
      <NoticeHero title={word('unavailableTitle')} lead={word('unavailableCustomer')}>
        <StaffNote title={word('closedForSales')} lines={[word(STAFF_LINE[reason])]} />
      </NoticeHero>
      <Panel label={word('station')}>
        <Fact label={word('outlet')} value={binding.outletName} />
        <Fact label={word('station')} value={`${binding.stationName} (${binding.stationId})`} />
      </Panel>
    </Fill>
  );
}

/**
 * What a station shows when its boot failed: no sales, the diner sent
 * elsewhere. The staff are told to restart it (no secure random source to
 * mint ids), or, when its store refused to open as this station, to call
 * support and keep its storage, since a restart changes nothing and the
 * store may hold sales not yet sent. Shown by the app's entry in place of a crash;
 * the entry logs the boot's error.
 */
export function StationNotStarted({ binding, reason = 'not started' }: { readonly binding: StationBinding; readonly reason?: 'not started' | 'store refused' }) {
  return (
    <LanguageProvider>
      <StationFrame trading={binding.trading}>
        <StationUnavailable binding={binding} reason={reason} />
      </StationFrame>
    </LanguageProvider>
  );
}
