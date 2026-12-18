// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { registry } from '@makan/domain';
import { emulators } from '@makan/emulators';
import { DEMO_SHOP } from '../demo-shop.ts';
import { bootStation, type Station } from '../runtime/boot.ts';
import { sampleData } from '../sample.ts';
import { useStationSync } from '../use-station-sync.ts';

/**
 * What the kiosk app is handed after each sync round (fnb-pos
 * docs/spec/station-sync.md 3): a photo the owner sets while the kiosk already
 * sells shows on the next round, with no change of what the kiosk may do.
 */
const u1 = DEMO_SHOP['u1'];
if (u1 === undefined) throw new Error('the demo shop has u1');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ station }: { readonly station: Station }) {
  const { synced, photos } = useStationSync(station, 5);
  return <p>{`${synced}: ${[...photos.keys()].sort().join(',')}`}</p>;
}

const rounds = () =>
  act(async () => {
    await new Promise((done) => {
      setTimeout(done, 50);
    });
  });

describe('a kiosk kept synced', () => {
  it('shows a photo kept while it already sells, without another change of state', async () => {
    const devices = emulators();
    const link = devices['cloud link'];
    const events = sampleData(u1);
    link.publish(events);
    const pointed = events.map((event) => registry.photoOf(event)?.mediaId).filter((id) => id !== undefined);
    const [late, ...ready] = pointed;
    if (late === undefined) throw new Error('the sample data points at no photo');
    for (const id of ready) link.publishPhoto(id, `file:///photos/${id}`);
    const station = await bootStation(u1, { devices, cloud: { link, warn: () => undefined } });
    const host = document.createElement('div');
    const root = createRoot(host);
    await act(() => {
      root.render(<Probe station={station} />);
      return Promise.resolve();
    });
    await rounds();
    expect(host.textContent).toBe(`ready: ${[...ready].sort().join(',')}`);
    link.publishPhoto(late, `file:///photos/${late}`);
    await rounds();
    expect(host.textContent).toBe(`ready: ${[...pointed].sort().join(',')}`);
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  });
});
