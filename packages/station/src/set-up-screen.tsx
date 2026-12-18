import type { Language } from '@makan/contracts/client';
import { Fill, LanguagePills, LanguageProvider, NoticeHero, StaffNote, StationFrame, Wordmark, useShellWords } from './kit/index.ts';

/**
 * What the installed app shows when its bundle names no station (fnb-pos
 * docs/spec/station-sync.md 2): the diner is sent to another kiosk or the
 * staff, and the staff read that it is not set up to sell. It names no outlet:
 * a kiosk not set up has none. It sells nothing, and it is never the demo shop.
 */
export function SetUpScreen({ language }: { readonly language?: Language }) {
  return (
    <LanguageProvider {...(language !== undefined && { initial: language })}>
      <StationFrame trading={null}>
        <NotSetUp />
      </StationFrame>
    </LanguageProvider>
  );
}

function NotSetUp() {
  const word = useShellWords();
  return (
    <Fill testID="set-up">
      <Wordmark />
      <LanguagePills />
      <NoticeHero title={word('unavailableTitle')} lead={word('unavailableCustomer')}>
        <StaffNote title={word('closedForSales')} lines={[word('notSetUpStaff')]} />
      </NoticeHero>
    </Fill>
  );
}
