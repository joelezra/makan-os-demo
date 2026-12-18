import type { Language } from '@makan/contracts/client';
import { Choices, Fact, Fill, NoticeHero, LanguageProvider, Panel, StaffNote, StationFrame, useShellWords } from './kit/index.ts';
import type { StationBinding } from './runtime/binding.ts';

/**
 * What a station shows when its disk is full while it boots (it cannot
 * rebuild its kept rows, so it cannot record a sale): the customer is sent to
 * another station or the staff, and the staff read why and that it opens by
 * itself once there is space. Shown by the app's entry while `bootWhenStored` tries
 * again; never a crash loop. `onFreeSpace` is the emulator's Free space
 * button (the laptop browser); the kiosk, on a real disk, has none.
 */
export function FullDiskScreen({ binding, language, onFreeSpace }: { readonly binding: StationBinding; readonly language?: Language; readonly onFreeSpace?: () => void }) {
  return (
    <LanguageProvider {...(language !== undefined && { initial: language })}>
      <StationFrame trading={binding.trading}>
        <FullDisk binding={binding} onFreeSpace={onFreeSpace} />
      </StationFrame>
    </LanguageProvider>
  );
}

function FullDisk({ binding, onFreeSpace }: { readonly binding: StationBinding; readonly onFreeSpace: (() => void) | undefined }) {
  const word = useShellWords();
  return (
    <Fill testID="disk-full">
      <NoticeHero title={word('unavailableTitle')} lead={word('unavailableCustomer')}>
        <StaffNote title={word('diskFullStaff')} lines={[word('diskFullDetail'), word('diskFullTrying')]} />
      </NoticeHero>
      <Panel label={word('station')}>
        <Fact label={word('outlet')} value={binding.outletName} />
        <Fact label={word('station')} value={`${binding.stationName} (${binding.stationId})`} />
      </Panel>
      {onFreeSpace !== undefined && (
        <Panel label={word('emulator')}>
          <Choices choices={[{ value: 'free', label: word('freeSpace') }]} onChoose={onFreeSpace} />
        </Panel>
      )}
    </Fill>
  );
}
