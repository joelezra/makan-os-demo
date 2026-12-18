import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Board, BoardJourney, Video } from '../src/contract.ts';
import { Home } from './home.tsx';
import { JourneyPage } from './journey.tsx';

const AT = new Date(Date.now() - 5 * 60_000).toISOString();

function video(screen: Video['screen'], title: string): Video {
  return { journey: 'kiosk.pay-ends', surface: 'station', ...(screen !== undefined && { screen }), title, at: AT, project: 'station-web', spec: 'features/kiosk/e2e/pay.station.spec.ts', key: '0123456789', specSha: 'sha', file: `kiosk.pay-ends.${title}.webm` };
}

const proposed: BoardJourney = {
  id: 'kiosk.pay-ends',
  title: 'Three failed payments end the order',
  promises: [{ id: 'p1', says: 'Nothing is charged.' }],
  recipes: [],
  status: 'proven',
  videos: [video('kiosk', 'the kiosk ends the order'), video('kitchen display', 'the kitchen gets no ticket')],
  proposed: true,
  isNew: false,
};

const board = (journeys: readonly BoardJourney[]): Board => ({ head: 'abc', dirty: false, checking: [], tracing: false, features: [{ feature: 'kiosk', title: 'Kiosk', about: 'The kiosk.', journeys }] });

const words = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replaceAll('&quot;', '"').replace(/\s+/g, ' ');

const statuses = (markup: string) => [...markup.matchAll(/class="showroom-status[^"]*">([^<]*)</g)].map(([, said]) => said);

describe('the showroom page', () => {
  it("a proposed journey's card says Proposed and nothing else, whatever its recipes' status", () => {
    const markup = renderToStaticMarkup(<Home board={board([proposed])} checking={false} asking={false} onCheck={() => undefined} since="" />);
    expect(statuses(markup)).toEqual(['Proposed']);
  });

  it("a proposed journey's own page says Proposed, never Proven as written", () => {
    const markup = renderToStaticMarkup(<JourneyPage board={board([proposed])} id={proposed.id} runId={undefined} />);
    expect(statuses(markup)).toEqual(['Proposed']);
  });

  it('a feature with only proposed journeys reads "N proposed", never "0 of 0 proven"', () => {
    const markup = words(renderToStaticMarkup(<Home board={board([proposed])} checking={false} asking={false} onCheck={() => undefined} since="" />));
    expect(markup).toContain('Kiosk 1 proposed');
    expect(markup).not.toContain('0 of 0 proven');
  });

  it('a feature with an approved journey counts only the approved', () => {
    const approved: BoardJourney = { id: 'kiosk.pay', title: 'Pay by card', promises: proposed.promises, recipes: [], status: 'not proven', videos: [], isNew: false };
    const markup = words(renderToStaticMarkup(<Home board={board([approved, proposed])} checking={false} asking={false} onCheck={() => undefined} since="" />));
    expect(markup).toContain('Kiosk 0 of 1 proven');
  });

  it('the caption under a station video names the screen its record holds', () => {
    const markup = words(renderToStaticMarkup(<JourneyPage board={board([proposed])} id={proposed.id} runId={undefined} />));
    expect(markup).toContain('On the kiosk');
    expect(markup).toContain('On the kitchen display');
    expect(markup).toContain('A test of the station app on the kiosk: "the kiosk ends the order"');
    expect(markup).toContain('A test of the station app on the kitchen display: "the kitchen gets no ticket"');
  });
});
