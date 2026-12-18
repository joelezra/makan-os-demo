import { describe, expect, it } from 'vitest';
import { board, type Evidence } from './board.ts';
import type { FeatureCatalog } from './contract.ts';

const catalog: FeatureCatalog = {
  contract: 1,
  feature: 'notes',
  title: 'Notes',
  about: 'Notes on a notebook.',
  journeys: [
    { id: 'notes.add', title: 'Add', promises: [{ id: 'notes.add.p1', says: 'A note is added' }], recipes: [{ name: 'add a note', about: '', steps: [], setup: 0, inputs: [], diagram: '' }, { name: 'add a note again', about: '', steps: [], setup: 0, inputs: [], diagram: '' }], trace: { text: 'notes.add', paths: ['features/notes/checks'] } },
    { id: 'notes.full', title: 'Full', promises: [{ id: 'notes.full.p1', says: 'A full notebook refuses' }], recipes: [{ name: 'fill it', about: '', steps: [], setup: 0, inputs: [], diagram: '' }], trace: { text: 'notes.full', paths: ['features/notes/checks'] } },
    { id: 'notes.share', title: 'Share', promises: [{ id: 'notes.share.p1', says: 'A note is shared' }], recipes: [], trace: { text: 'notes.share', paths: ['features/notes/checks'] } },
  ],
};

const evidence = (over: Partial<Evidence> = {}): Evidence => ({
  head: 'h2',
  dirty: false,
  verified: new Map([['notes', { commit: 'h2', dirty: false, at: '2026-10-14T00:00:00Z', passed: ['add a note again'], failed: [{ name: 'add a note', why: 'step 2: refused' }, { name: 'fill it', why: 'step 1: exit 2' }] }]]),
  arrivals: new Map([
    ['notes.add', { commit: 'c2', date: '2026-10-12T00:00:00+08:00', subject: 'add' }],
    ['notes.full', { commit: 'c1', date: '2026-10-01T00:00:00+08:00', subject: 'full' }],
  ]),
  checking: [],
  tracing: false,
  ...over,
});

const journeys = (from: Evidence) => board([catalog], from).features[0]?.journeys ?? [];

describe('board', () => {
  it('a journey is proven when one of its recipes held, not proven when none did or none drives it', () => {
    expect(journeys(evidence()).map((journey) => [journey.id, journey.status])).toEqual([
      ['notes.add', 'proven'],
      ['notes.full', 'not proven'],
      ['notes.share', 'not proven'],
    ]);
  });

  it('each recipe says whether it held, and why not', () => {
    expect(journeys(evidence())[0]?.recipes).toEqual([
      { name: 'add a note', about: '', steps: [], setup: 0, inputs: [], diagram: '', held: false, why: 'step 2: refused' },
      { name: 'add a note again', about: '', steps: [], setup: 0, inputs: [], diagram: '', held: true },
    ]);
  });

  it('nothing is proven before a check ran, or when the check could not run', () => {
    expect(journeys(evidence({ verified: new Map() })).map((journey) => journey.status)).toEqual(['not checked', 'not checked', 'not checked']);
    const broken = new Map([['notes', { commit: 'h2', dirty: false, at: '', passed: [], failed: [], broken: 'exit 5' }]]);
    expect(journeys(evidence({ verified: broken })).map((journey) => journey.status)).toEqual(['not checked', 'not checked', 'not checked']);
  });

  it("lists every video of a journey under it, and marks a proposed journey's", () => {
    const video = (journey: string, key: string) => ({ journey, surface: 'station' as const, screen: 'kiosk' as const, title: key, at: '', project: 'station-web', spec: 'features/notes/e2e/a.station.spec.ts', key, specSha: '', file: `${journey}.${key}.webm` });
    const proposed: FeatureCatalog = { ...catalog, journeys: [...catalog.journeys, { id: 'notes.print', title: 'Print', promises: [{ id: 'notes.print.p1', says: 'A note is printed' }], recipes: [], trace: { text: 'notes.print', paths: [] }, proposed: true }] };
    const shown = board([proposed], evidence({ videos: [video('notes.add', 'a'), video('notes.print', 'b'), video('notes.add', 'c')] })).features[0]?.journeys ?? [];
    expect(shown.map((journey) => [journey.id, journey.videos.map((one) => one.title), journey.proposed])).toEqual([
      ['notes.add', ['a', 'c'], undefined],
      ['notes.full', [], undefined],
      ['notes.share', [], undefined],
      ['notes.print', ['b'], true],
    ]);
  });

  it('new since a point: proven, and arrived after it; never when the point is unknown', () => {
    const since = (found: boolean) => ({ ref: 'c1', found, kind: 'commit' as const, firstVisit: false, isNew: (arrival: { commit: string }) => arrival.commit !== 'c1' });
    expect(journeys(evidence({ since: since(true) })).map((journey) => journey.isNew)).toEqual([true, false, false]);
    expect(journeys(evidence({ since: since(false) })).map((journey) => journey.isNew)).toEqual([false, false, false]);
  });

  it('a proposed journey is never new, as it is never counted', () => {
    const since = { ref: 'c1', found: true, kind: 'commit' as const, firstVisit: false, isNew: () => true };
    const proposed: FeatureCatalog = { ...catalog, journeys: catalog.journeys.map((journey) => (journey.id === 'notes.add' ? { ...journey, proposed: true as const } : journey)) };
    const shown = board([proposed], evidence({ since })).features[0]?.journeys ?? [];
    expect(shown.map((journey) => [journey.id, journey.status, journey.isNew])).toEqual([
      ['notes.add', 'proven', false],
      ['notes.full', 'not proven', false],
      ['notes.share', 'not proven', false],
    ]);
  });
});
