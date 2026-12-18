import { Attract, ChoiceCards, LanguagePills, OutlinePill, Popup, useCopy, useSession, type ScreenProps } from '@makan/station/kit';
import { DEFAULT_ADS } from './ads.ts';
import { DINING_WORD, copy } from './copy.ts';
import { useOrder, type Dining } from './order-state.ts';

/**
 * The start page (after the client's reference kiosk, Joel 2026-11-15): a
 * full-screen ad and the languages; a tap anywhere asks dine in or takeaway
 * in a pop-up over it (once per order and first, Joel S2, S7). A tap on
 * either card starts the order (the draft) and goes on to the order page (a
 * member adds the cashback after paying, on their phone: journey
 * crm.cashback-claim); Back closes the pop-up with nothing started.
 */
export function Start({ go }: ScreenProps) {
  const say = useCopy(copy);
  const order = useOrder();
  const [asking, setAsking] = useSession<true>('bill-and-receipt.asking');
  const choose = (answer: Dining) => () => {
    void order.begin().then((started) => {
      if (!started) return;
      order.chooseDining(answer);
      go('order');
    });
  };
  const close = () => {
    setAsking(undefined);
  };
  return (
    <Attract
      ad={DEFAULT_ADS.start.image}
      adLabel={say('adLabel')}
      prompt={say('tapStart')}
      onStart={() => {
        setAsking(true);
      }}
      languages={<LanguagePills />}
      {...(asking === true && {
        popup: (
          <Popup
            testID="dining-popup"
            variant="bare"
            title={say('diningTitle')}
            onClose={close}
            foot={<OutlinePill testID="back" label={say('back')} onPress={close} />}
          >
            <ChoiceCards
              choices={[
                { testID: 'dining-dine-in', icon: 'dine in', label: say(DINING_WORD['dine in']), onPress: choose('dine in') },
                { testID: 'dining-takeaway', icon: 'takeaway', label: say(DINING_WORD.takeaway), onPress: choose('takeaway') },
              ]}
            />
          </Popup>
        ),
      })}
    />
  );
}
