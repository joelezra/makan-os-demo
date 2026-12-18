import { useState } from 'react';
import { DemoButtons, DemoGroup, useBinding, useDemoPeer, useHold, useRows } from '@makan/station/kit';
import { KitchenSettingsSet, kdsTicket, kitchenSettings } from '../domain/index.ts';
import { DEFAULT_KITCHEN_SETTINGS } from '../domain/values.ts';
import { DEMO_ORDERS, kitchenOrderOf } from './demo-orders.ts';

/** The highest buzzer the demo deals before it starts again at 1 (the outlet's pool is larger; small numbers read faster in a demo). */
const DEMO_BUZZERS = 60;

/**
 * Demo only, beside a KDS in the laptop browser: a diner pays at the demo
 * kiosk u1 in this page (it sends the kitchen order over the emulated shop
 * LAN, as at the outlet), on the next buzzer or the last one again (a
 * clash), each bowl on its own clip; and the outlet's look, dark or light,
 * as the command center would set it.
 */
export function KitchenDemo() {
  const peer = useDemoPeer();
  const hold = useHold();
  const { outletId } = useBinding();
  const tickets = useRows(kdsTicket);
  const settings = useRows(kitchenSettings)?.get(outletId) ?? DEFAULT_KITCHEN_SETTINGS;
  const [sent, setSent] = useState(0);
  const [said, setSaid] = useState('');
  if (peer === undefined) return null;
  const rows = [...(tickets?.values() ?? [])];
  const lastBuzzer = rows.reduce((top, t) => (Date.parse(t.placedAt) >= top.at ? { at: Date.parse(t.placedAt), n: t.callNumber } : top), { at: 0, n: 20 }).n;
  const lastClip = rows.reduce((top, t) => Math.max(top, ...t.bowls.map((b) => b.clip ?? 0)), 0);
  const pay = async (index: number, sameBuzzer: boolean) => {
    const order = DEMO_ORDERS[index];
    if (order === undefined) return;
    const buzzer = sameBuzzer ? lastBuzzer : (lastBuzzer % DEMO_BUZZERS) + 1;
    const answer = await peer('u1', 'send order to kitchen', kitchenOrderOf(order, buzzer, lastClip + 1, sent + 1));
    setSent(sent + 1);
    setSaid(answer.outcome === 'accepted' ? `Kiosk u1 sent buzzer ${String(buzzer)}: ${order.label}` : `Kiosk u1 could not send it: ${answer.refusal}`);
  };
  return (
    <>
      <DemoGroup title="A diner pays at kiosk u1" note={said === '' ? 'The kiosk sends the paid order to the kitchen over the shop LAN.' : said}>
        <DemoButtons columns={1} choices={DEMO_ORDERS.map((order, index) => ({ value: String(index), label: order.label }))} onChoose={(value) => void pay(Number(value), false)} />
        <DemoButtons columns={1} choices={[{ value: '0', label: 'Same buzzer as the last order' }]} onChoose={() => void pay(Math.floor(Math.random() * DEMO_ORDERS.length), true)} />
      </DemoGroup>
      {hold !== undefined && (
        <DemoGroup title="Kitchen look" note="An outlet setting, set in the command center.">
          <DemoButtons
            choices={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }] as const}
            chosen={settings.theme}
            onChoose={(theme) => {
              hold([{ event: KitchenSettingsSet, payload: { settings: { ...settings, theme }, was: settings }, atStationOutlet: true }]);
            }}
          />
        </DemoGroup>
      )}
    </>
  );
}
