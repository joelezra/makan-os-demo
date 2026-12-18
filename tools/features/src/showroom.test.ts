import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Registry } from '@makan/contracts';
import { journeyDiagram, setupOf, showroomCatalog, wordsRule, type Showroom } from './showroom.ts';

const schema = z.object({ campaign: z.object({ name: z.string(), trigger: z.enum(['on sign-up', 'on first redemption']) }) });
const registry = { feature: (name: string) => (name === 'notes' ? { commands: { 'set note campaign': { command: { schema }, emits: [] } } } : undefined) } as unknown as Registry;

const sources = (fields: Readonly<Record<string, string | null>>, values: Readonly<Record<string, string>>): Showroom => ({
  registry,
  routes: new Map(),
  checks: new Map([
    [
      'notes',
      {
        recipes: [{ name: 'refer', intent: '', files: { 'refer.json': JSON.stringify({ campaign: { name: 'Bring a friend', trigger: 'on sign-up' } }) }, steps: [{ line: 'notes set-note-campaign --from refer.json' }] }],
        words: { title: 'Notes', commands: {}, events: {}, projections: {}, fields, values },
      },
    ],
  ]),
});

describe('F13: a setting the owner may change has owner words', () => {
  it('names each field and each choice without words, and nothing once they have them', () => {
    expect(wordsRule(sources({ 'campaign.name': 'Campaign name' }, { 'on sign-up': 'the friend joins' })).map((finding) => finding.message)).toEqual([
      "the field 'campaign.trigger' of refer.json (recipe 'refer' of notes) has no owner words",
      "the choice 'on first redemption' in refer.json (recipe 'refer' of notes) has no owner words",
    ]);
    expect(wordsRule(sources({ 'campaign.name': null, 'campaign.trigger': 'Pays out when' }, { 'on sign-up': 'the friend joins', 'on first redemption': "the friend's first visit" }))).toEqual([]);
  });
});

describe('a journey as a picture', () => {
  const steps = [
    { who: 'The manager', does: 'sets up a campaign', records: ['The campaign was set up'], promises: [] },
    { who: 'A customer', does: 'joins', records: ['A new member joined'], promises: ['A new member joined'] },
    { who: "The customer's phone", does: 'receives the code', records: [], promises: [] },
    { who: 'The manager', does: 'looks at the member list', records: [], promises: [], screen: '/g/:groupId/notes/members' },
  ];

  it('frames the setup, then draws who acts, what is recorded and which screen shows it', () => {
    expect(setupOf(steps)).toBe(1);
    expect(journeyDiagram(steps).split('\n')).toEqual([
      'sequenceDiagram',
      '  actor A1 as The manager',
      '  participant S2 as Makan OS',
      '  actor A3 as A customer',
      "  actor A4 as The customer's phone",
      '  participant S5 as Members page',
      '  rect rgba(0, 0, 0, 0.05)',
      '  A1->>S2: sets things up, 1 step',
      '  end',
      '  A3->>S2: joins',
      '  Note over S2: A new member joined',
      '  S2-->>A4: sends the code',
      '  A1->>S5: looks at the member list',
    ]);
  });
});

describe('a station journey in the showroom', () => {
  const kiosk = { name: 'kiosk', intent: '' };
  const registry = {
    feature: (name: string) => (name === 'kiosk' ? { commands: { 'start order': { emits: ['order started'] }, 'weigh it': { emits: ['bowl weighed'] } } } : undefined),
    seams: () => [
      { name: 'scale', scenarios: ['stable', 'checksum-error'] },
      { name: 'printer', scenarios: [] },
    ],
  } as unknown as Registry;
  const steps = [
    { line: 'kiosk start-order --station u1', expect: 'accepted', events: ['order started'] },
    { line: 'seam scale arm checksum-error' },
    { line: 'seam scale feed 150' },
    { line: 'kiosk weigh-it --station u1', expect: { refused: 'scale reading failed' } },
    { line: 'kiosk show orders --station u1', expect: 'rows', row: {} },
    { line: 'seam printer inbox --key {orderId}', printed: { kind: 'receipt', lines: [{ kind: 'text', text: 'COPY', size: 'large' }, { kind: 'pair', left: 'Receipt', right: 'A-1' }] } },
    { line: 'seam printer inbox --key {otherId}', printed: 'nothing' },
  ] as const;
  const sources: Showroom = {
    registry,
    routes: new Map(),
    checks: new Map([
      [
        'kiosk',
        {
          recipes: [{ name: 'weigh', intent: '', journey: 'kiosk.weigh', steps }],
          words: { title: 'Kiosk', commands: { 'start order': { who: 'A diner', does: 'starts an order' }, 'weigh it': 'weighs the bowl' }, events: { 'order started': 'An order started', 'bowl weighed': 'The bowl was weighed' }, projections: { orders: 'looks at the orders' }, fields: {}, values: {} },
        },
      ],
    ]),
  };

  it('names the station, the seam and the refusal for what they are, the printer and its paper too, never the manager or a code sent to a phone', () => {
    const catalog = JSON.parse(showroomCatalog(sources, kiosk as never, [{ id: 'kiosk.weigh', name: 'A bowl is weighed' }])) as { journeys: { recipes: { steps: { who: string; does: string; records: string[]; promises: string[] }[] }[] }[] };
    expect(catalog.journeys[0]?.recipes[0]?.steps.map(({ who, does, records, promises }) => ({ who, does, records, promises }))).toEqual([
      { who: 'A diner', does: 'starts an order', records: ['An order started'], promises: ['An order started'] },
      { who: 'The test system', does: 'sets the scale to checksum-error', records: [], promises: [] },
      { who: 'The scale', does: 'reads 150', records: [], promises: [] },
      { who: 'The station', does: 'weighs the bowl', records: [], promises: ['Refused: scale reading failed'] },
      { who: 'The station', does: 'looks at the orders', records: [], promises: [] },
      { who: 'The printer', does: 'shows what it printed', records: [], promises: ['Prints a receipt holding, in order: COPY (large), Receipt A-1'] },
      { who: 'The printer', does: 'shows what it printed', records: [], promises: ['Prints nothing'] },
    ]);
  });

  it('lists a proposed journey after the approved ones, marked proposed, with the recipe that proves it', () => {
    const catalog = JSON.parse(showroomCatalog(sources, kiosk as never, [{ id: 'kiosk.pay', name: 'A bowl is paid' }, { id: 'kiosk.weigh', name: 'A bowl is weighed', proposed: true }])) as { journeys: { id: string; proposed?: boolean; recipes: unknown[] }[] };
    expect(catalog.journeys.map((journey) => [journey.id, journey.proposed, journey.recipes.length])).toEqual([
      ['kiosk.pay', undefined, 0],
      ['kiosk.weigh', true, 1],
    ]);
  });
});

describe('the showroom reads a recipe line in the words the CLI gets (recipeWords)', () => {
  const quoted = (line: string): Showroom => ({
    registry: {
      feature: (name: string) => (name === 'notes' ? { commands: { 'set note campaign': { command: { schema }, emits: [] } } } : undefined),
      seams: () => [],
    } as unknown as Registry,
    routes: new Map(),
    checks: new Map([
      [
        'notes',
        {
          recipes: [
            { name: 'refer', intent: '', journey: 'notes.refer', files: { 'refer.json': JSON.stringify({ campaign: { name: 'Bring a friend', trigger: 'on sign-up' } }) }, steps: [{ line, events: ['note campaign set'] }] },
          ],
          words: { title: 'Notes', commands: {}, events: {}, projections: { campaigns: 'looks at the campaigns' }, fields: {}, values: {} },
        },
      ],
    ]),
  });
  const catalog = (sources: Showroom) =>
    JSON.parse(showroomCatalog(sources, { name: 'notes', intent: '' } as never, [{ id: 'notes.refer', name: 'A campaign is set' }])) as {
      journeys: { recipes: { steps: { who: string }[]; inputs: { file: string }[] }[] }[];
    };

  it('finds the file a quoted `--from "refer.json"` reads, for the inputs and for F13', () => {
    expect(catalog(quoted('notes set-note-campaign --from "refer.json"')).journeys[0]?.recipes[0]?.inputs.map((input) => input.file)).toEqual(['refer.json']);
    expect(wordsRule(quoted('notes set-note-campaign  --from "refer.json"')).map((finding) => finding.message)).toEqual([
      "the field 'campaign.name' of refer.json (recipe 'refer' of notes) has no owner words",
      "the field 'campaign.trigger' of refer.json (recipe 'refer' of notes) has no owner words",
      "the choice 'on sign-up' in refer.json (recipe 'refer' of notes) has no owner words",
      "the choice 'on first redemption' in refer.json (recipe 'refer' of notes) has no owner words",
    ]);
  });

  it('draws a quoted `"--station"` step as the station', () => {
    expect(catalog(quoted('notes show campaigns "--station" u1')).journeys[0]?.recipes[0]?.steps.map((step) => step.who)).toEqual(['The station']);
  });
});
