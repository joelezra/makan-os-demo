import { describe, expect, it } from 'vitest';
import { journeysGenJson, parseTable, parseVendored, tableOf, vendored } from './journeys-table.ts';

const COMMIT = '0c94088d0b88b510e52201a6d5763649f1ca365f';
const HEAD = ['| Id | Journey | Rests on |', '| --- | --- | --- |'];
const table = (...rows: string[]) => [...HEAD, ...rows].join('\n');
const MVP = [
  '## Earlier',
  '',
  '| Not | The | Table |',
  '',
  '### Journeys',
  '',
  'Prose about the table.',
  '',
  table('| `talk.sign-up` | A customer signs up | Rule 4 |', '| `shout.sold-out` | A sold-out dish cannot be ordered | Ruling 2026-10-12 |', '| `till.terminal-held` | Pay waits | Proposed: slice 2; payments.md |'),
  '',
  '## Configuration the pilot supplies',
  '',
  '| a | b | c |',
].join('\n');

describe('the Journeys table of fnb-pos docs/spec/mvp.md', () => {
  it('takes the one table under "### Journeys", up to the next heading', () => {
    expect(tableOf(MVP).split('\n')).toHaveLength(5);
    expect(tableOf(MVP).startsWith('| Id | Journey | Rests on |')).toBe(true);
  });

  it('refuses a spec with no Journeys section, or no table, or two tables in it', () => {
    expect(() => tableOf('## Other\n')).toThrow('no "### Journeys" heading');
    expect(() => tableOf('### Journeys\n\nprose only\n')).toThrow('no table');
    expect(() => tableOf(`### Journeys\n\n${table('| `a.b` | x | y |')}\n\nmore\n\n${table('| `a.c` | x | y |')}\n`)).toThrow('2 tables');
  });

  it('lists approved journeys in table order, and a "Proposed:" one apart', () => {
    expect(parseTable(tableOf(MVP))).toEqual({
      surfaces: false,
      approved: [
        { id: 'talk.sign-up', name: 'A customer signs up' },
        { id: 'shout.sold-out', name: 'A sold-out dish cannot be ordered' },
      ],
      proposed: [{ id: 'till.terminal-held', name: 'Pay waits', restsOn: 'Proposed: slice 2; payments.md' }],
    });
  });

  it('refuses any row not of three cells with the id alone in backticks, naming the line', () => {
    expect(() => parseTable(table('| `talk.a` | x |'))).toThrow('line 3: a row has three cells (id, journey, rests on), this one has 2');
    expect(() => parseTable(table('| `talk.a` | x | y | z |'))).toThrow('this one has 4');
    expect(() => parseTable(table('| talk.a | x | y |'))).toThrow("line 3: the id cell is the id alone in backticks, not 'talk.a'");
    expect(() => parseTable(table('| `Talk.A` | x | y |'))).toThrow("line 3: 'Talk.A' is not <feature>.<journey> in lower-case words");
    expect(() => parseTable(table('| `talk.a` |  | y |'))).toThrow('line 3: the journey cell is empty');
    expect(() => parseTable(table('| `talk.a` | x | y |', '| `talk.a` | z | y |'))).toThrow("line 4: 'talk.a' is listed twice");
    expect(() => parseTable(['| Id | Journey |', '| --- | --- |'].join('\n'))).toThrow('line 1: the header is');
  });

  it('says a three-column table has no Surface and User columns, and its journeys no fields of them', () => {
    const parsed = parseTable(table('| `talk.a` | x | y |'));
    expect(parsed.surfaces).toBe(false);
    expect(parsed.approved).toEqual([{ id: 'talk.a', name: 'x' }]);
  });

  it('reads a five-column table: each journey, proposed ones too, carries its surface and user', () => {
    const five = (...rows: string[]) => ['| Id | Journey | Rests on | Surface | User |', '| --- | --- | --- | --- | --- |', ...rows].join('\n');
    expect(parseTable(five('| `talk.a` | x | Rule 1 | unattended station | customer |', '| `talk.b` | y | Rule 2 | none | none |', '| `talk.c` | z | Proposed: later | KDS display | cook |'))).toEqual({
      surfaces: true,
      approved: [
        { id: 'talk.a', name: 'x', surface: 'unattended station', user: 'customer' },
        { id: 'talk.b', name: 'y', surface: 'none', user: 'none' },
      ],
      proposed: [{ id: 'talk.c', name: 'z', surface: 'KDS display', user: 'cook', restsOn: 'Proposed: later' }],
    });
    expect(() => parseTable(five('| `talk.a` | x | y | till | customer |'))).toThrow("line 3: 'talk.a' has the surface 'till', not one of unattended station, KDS display, command center, customer page, member page, none");
    expect(() => parseTable(five('| `talk.a` | x | y | unattended station | Customer |'))).toThrow("line 3: 'talk.a' has the user 'Customer', not one of customer, cook, outlet staff, outlet manager, warehouse manager, owner, finance, analyst, our own staff, none");
    expect(() => parseTable(five('| `talk.a` | x | y | none | owner |'))).toThrow("line 3: 'talk.a' has the surface 'none' and the user 'owner': none goes only with none");
    expect(() => parseTable(five('| `talk.a` | x | y | unattended station | none |'))).toThrow("line 3: 'talk.a' has the surface 'unattended station' and the user 'none': none goes only with none");
    expect(() => parseTable(five('| `talk.a` | x | y |'))).toThrow('line 3: a row has five cells (id, journey, rests on, surface, user), this one has 3');
    expect(() => parseTable(['| Id | Journey | Rests on | Surface | User |', '| --- | --- | --- |'].join('\n'))).toThrow("line 2: the header is '| --- | --- | --- | --- | --- |'");
  });

  it('keeps an escaped pipe inside a cell', () => {
    expect(parseTable(table('| `talk.a` | x \\| y | z |')).approved).toEqual([{ id: 'talk.a', name: 'x | y' }]);
  });
});

describe('the vendored copy and its stamp', () => {
  const copy = vendored({ commit: COMMIT, table: tableOf(MVP) });

  it('round-trips: the stamp names the fnb-pos commit, and the table comes back byte for byte', () => {
    expect(copy.split('\n')[0]).toBe(`fnb-pos ${COMMIT} docs/spec/mvp.md "### Journeys"`);
    expect(parseVendored(copy)).toEqual({ commit: COMMIT, table: tableOf(MVP) });
  });

  it('refuses a table edited by hand: its hash no longer matches the stamp', () => {
    const edited = copy.replace('A customer signs up', 'A customer signs up fast');
    expect(() => parseVendored(edited)).toThrow('edited by hand');
  });

  it('refuses a stamp that is not a full commit sha', () => {
    expect(() => parseVendored(copy.replace(COMMIT, 'main'))).toThrow('line 1');
  });

  it('renders journeys.gen.json from the vendored copy alone, the same every time', () => {
    const json = journeysGenJson(parseVendored(copy));
    expect(json).toBe(journeysGenJson(parseVendored(copy)));
    const parsed = JSON.parse(json) as { source: { commit: string }; approved: unknown[]; proposed: unknown[] };
    expect(parsed.source.commit).toBe(COMMIT);
    expect([parsed.approved.length, parsed.proposed.length]).toEqual([2, 1]);
  });

  it('carries the surface and user of a five-column table into journeys.gen.json, the proposed rests-on last', () => {
    const five = ['| Id | Journey | Rests on | Surface | User |', '| --- | --- | --- | --- | --- |', '| `talk.a` | x | y | unattended station | customer |', '| `talk.b` | z | Proposed: later | none | none |'].join('\n');
    const json = journeysGenJson(parseVendored(vendored({ commit: COMMIT, table: five })));
    expect(json).toContain('\n    {"id":"talk.a","name":"x","surface":"unattended station","user":"customer"}\n');
    expect(json).toContain('\n    {"id":"talk.b","name":"z","surface":"none","user":"none","restsOn":"Proposed: later"}\n');
  });
});
