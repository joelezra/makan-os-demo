import { useEffect, useRef } from 'react';
import { BigNumber, Buttons, Heading, Hero, KioskBody, KioskButton, KioskHeader, KioskScreen, Lead, QrCard, TapAnywhere, formatMoney, useBinding, useCopy, type ScreenProps } from '@makan/station/kit';
import { useCashbackOffer } from './cashback.ts';
import { DINING_WORD, copy } from './copy.ts';
import { useOrder } from './order-state.ts';

/** How long the paid screen stays before the kiosk starts over by itself. */
const DONE_SECONDS = 10;
const CASHBACK_SECONDS = 30;
/** A tap on the paid screen starts a new order, but not in its first second: the tap that paid never carries over. */
const TAP_AFTER_MS = 1000;

/**
 * The end of the order once paid, after the client's reference kiosk (Joel
 * 2026-11-15): the buzzer to take, big, then back to Start on a tap anywhere
 * (after its first second) or by itself after DONE_SECONDS through the shell's Start over (which ends the
 * order and clears its session); Start a new order does it at once. When the
 * bill earns cashback, the QR to add it on the diner's phone (journey
 * crm.cashback-claim): the screen stays CASHBACK_SECONDS while it asks or
 * shows it, DONE_SECONDS once there is none. The QR's time counts from when
 * it appears, so one that comes on the last ask still stays its full time;
 * the others count from when the screen was drawn. A tap on the QR's card is
 * the diner reaching for it, never a new order. The screen keeps its own time,
 * so it holds the shell's idle ask while shown: the outlet's idle times never
 * cut the QR's time short.
 */
export function Done({ startOver, holdIdle }: ScreenProps) {
  const say = useCopy(copy);
  const order = useOrder();
  const { market } = useBinding();
  const cashback = useCashbackOffer(order.draftId);
  const seconds = cashback.state === 'none' ? DONE_SECONDS : CASHBACK_SECONDS;
  const drawnAt = useRef(Date.now());
  // The shell hands a new startOver on each of its renders: the wait keeps the latest and is never restarted by one.
  const latest = useRef(startOver);
  latest.current = startOver;
  useEffect(() => {
    holdIdle(true);
    return () => {
      holdIdle(false);
    };
  }, [holdIdle]);
  useEffect(() => {
    // An interval, not a timeout: it runs once (Start over leaves the screen and clears it) on the clock the pay waits tick on.
    const from = cashback.state === 'shown' ? Date.now() : drawnAt.current;
    const left = from + seconds * 1000 - Date.now();
    if (left <= 0) {
      latest.current();
      return undefined;
    }
    const back = setInterval(() => {
      latest.current();
    }, left);
    return () => {
      clearInterval(back);
    };
  }, [seconds, cashback.state]);
  return (
    <KioskScreen
      header={<KioskHeader {...(order.member !== undefined && { member: order.member })} {...(order.dining !== undefined && { dining: say(DINING_WORD[order.dining]) })} />}
      footer={
        <Buttons>
          <KioskButton primary testID="new-order" label={say('newOrder')} onPress={startOver} />
        </Buttons>
      }
    >
      <TapAnywhere testID="done-tap" label={say('newOrder')} armAfterMs={TAP_AFTER_MS} onPress={startOver}>
        <KioskBody>
          <Hero>
            <Heading size="end">{say('endTitle')}</Heading>
            <Lead>{say('endSub')}</Lead>
            {order.buzzer !== undefined && (
              <>
                <BigNumber label={say('yourBuzzer')} value={String(order.buzzer)} testID="done-buzzer" />
                <Lead>{say('takeBuzzer', { n: order.buzzer })}</Lead>
              </>
            )}
            {cashback.state === 'shown' && (
              <QrCard
                testID="done-cashback"
                arrive="celebrate"
                title={cashback.promisedSen > 0 ? say('cashbackTitle', { amount: formatMoney(market, cashback.promisedSen) }) : say('cashbackMemberTitle')}
                lead={say('cashbackScan', { hours: cashback.collectHours })}
                value={cashback.link}
                {...(cashback.promisedSen > 0 && cashback.higherEarnMore && { note: say('cashbackHigher') })}
              />
            )}
          </Hero>
        </KioskBody>
      </TapAnywhere>
    </KioskScreen>
  );
}
