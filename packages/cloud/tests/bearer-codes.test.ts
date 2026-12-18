import { createHash, createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BEARER_CODE_PATTERN, EventId, CommandId, GroupId, Instant, bearerCodeOf, type Actor, type AnyFeature, type NewEvent, type Registry, type StoredEvent } from '@makan/contracts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';
import { idMinter } from '../src/ids.ts';
import { buildCloud, type Cloud } from '../src/main.ts';
import { groupRuntime, type GroupRuntime, type Outcome } from '../src/runtime/group-runtime.ts';
import { pgStore, pgliteSql, type Sql } from '../src/store/pg-store.ts';
import type { Store } from '../src/store/store.ts';
import { TICKET_PREFIX, cloakroom, withCloakroom as registry } from './fixture-cloakroom.ts';
import { otherGroupId, uuid7 } from './fixture-feature.ts';

/** Each test boots a fresh PGlite; see runtime.test.ts for why the limits are longer. */
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * Bearer codes (kit/bearer-code.ts) on the fixture cloakroom, through the real
 * store and runtime: the cloud draws the codes, the database holds only keyed
 * hashes, a scan is swapped for what it names before any decider runs, and a
 * code is given out once.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staff: Actor = { kind: 'staff', staffId: FIXTURE_OWNER, role: 'owner' };
const KEY_1 = new TextEncoder().encode('bearer code test key one, test data only');
const KEY_2 = new TextEncoder().encode('bearer code test key two, test data only');
const identityKeySecret = new TextEncoder().encode('bearer-codes-test-identity-secret');
const now = '2026-11-13T02:00:00.000Z' as Instant;
const clock = () => now;
const ids = idMinter();

let sql: Sql;
let store: Store;
let runtime: GroupRuntime;

const storeWith = (codeKeys?: { readonly mintWith: number; readonly keys: ReadonlyMap<number, Uint8Array> }) => pgStore(sql, { clock, identityKeySecret, registry, ...(codeKeys !== undefined && { codeKeys }) });

beforeEach(async () => {
  sql = await pgliteSql();
  store = storeWith({ mintWith: 1, keys: new Map([[1, KEY_1]]) });
  await store.migrate();
  await store.groups.open(groupId, now);
  await store.groups.open(otherGroupId, now);
  runtime = groupRuntime({ store, registry, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
});
afterEach(async () => {
  await sql.end();
});

/** Append events to the group's stream in one transaction, as the runtime does after a decision. */
const append = (target: Store, events: readonly NewEvent[]) =>
  target.withGroupStream(groupId, async (tx) => {
    await tx.append(events);
  });

const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex');
const indexRows = () => sql.query<{ group_id: string; key_id: number; code_key: string; ref: string }>("select group_id::text as group_id, key_id, encode(code_key, 'hex') as code_key, ref::text as ref from code_index order by code_key");

/** A `tickets printed` event for `tx.append`, as the decider would emit it for these keys. */
function printed(n: number, keyId: number, codeKeys: readonly string[], group = groupId): NewEvent {
  return {
    kind: 'tickets printed',
    kindVersion: 1,
    payload: { batchId: uuid7(7, n), count: codeKeys.length, keyId, tickets: codeKeys.map((codeKey, at) => ({ serial: at + 1, codeKey })) },
    eventId: EventId.parse(uuid7(5, n)),
    streamId: group,
    commandId: CommandId.parse(uuid7(6, n)),
    groupId: group,
    actor: staff,
    eventTime: now,
  };
}

function accepted(outcome: Outcome): { readonly events: readonly StoredEvent[]; readonly minted?: readonly string[] } {
  if (outcome.outcome !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(outcome)}`);
  return outcome;
}
const print = (count: number, extra: Record<string, unknown> = {}, commandId?: string) => runtime.execute(groupId, staff, { kind: 'print tickets', body: { count, ...extra }, ...(commandId !== undefined && { commandId }) });
const hold = (body: Record<string, unknown>) => runtime.execute(groupId, staff, { kind: 'hold ticket', body });

/** Every row of every table that could keep a value, as one text. */
async function everythingStored(): Promise<string> {
  const tables = await sql.query<{ name: string }>("select table_name as name from information_schema.tables where table_schema = 'public' order by 1");
  const dumps = await Promise.all(tables.map(async ({ name }) => (await sql.query<{ line: string }>(`select t::text as line from "${name}" t`)).map((row) => row.line).join('\n')));
  return dumps.join('\n');
}

describe('bearerCodeOf', () => {
  it('takes the ten characters as they are, with or without the declared prefix', () => {
    expect(bearerCodeOf('7K2M9QX4TB')).toBe('7K2M9QX4TB');
    expect(bearerCodeOf('KMV-7K2M9QX4TB', 'KMV-')).toBe('7K2M9QX4TB');
    expect(bearerCodeOf('7K2M9QX4TB', 'KMV-')).toBe('7K2M9QX4TB');
  });

  it('folds nothing: small letters, a look-alike I, L or O, and spaces around are not a code (the station sends the canonical spelling)', () => {
    for (const text of ['7k2m9qx4tb', 'kmv-7K2M9QX4TB', 'KMV-7k2m9qx4tb', 'I0L1O00000', '7K2M9QX4TO', '7K2M9QX4TI', '7K2M9QX4TL', ' 7K2M9QX4TB', '7K2M9QX4TB ', 'KMV- 7K2M9QX4TB']) expect(bearerCodeOf(text, 'KMV-')).toBeNull();
  });

  it('answers null for what is not a code: a wrong length, a U, the prefix alone, another prefix, a link', () => {
    for (const text of ['', 'KMV-', '7K2M9QX4T', '7K2M9QX4TBB', 'UUUUUUUUUU', 'ABC-7K2M9QX4TB', 'KMV-KMV-7K2M9QX4TB', 'https://example.test/join?c=7K2M9QX4TB']) expect(bearerCodeOf(text, 'KMV-')).toBeNull();
  });
});

describe('store.codes', () => {
  it('mints codes of the pattern, all distinct across 5,000, and never the same batch twice', async () => {
    const first = await store.codes.mint(groupId, 5000);
    const second = await store.codes.mint(groupId, 5000);
    expect(first.keyId).toBe(1);
    expect(first.codes).toHaveLength(5000);
    for (const { code, codeKey } of first.codes) {
      expect(code).toMatch(BEARER_CODE_PATTERN);
      expect(codeKey).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(first.codes.map((minted) => minted.code)).size).toBe(5000);
    expect(new Set(first.codes.map((minted) => minted.codeKey)).size).toBe(5000);
    const again = new Set(second.codes.map((minted) => minted.code));
    expect(first.codes.filter((minted) => again.has(minted.code))).toEqual([]);
  });

  it('spreads the characters of a code evenly over the alphabet', async () => {
    const { codes } = await store.codes.mint(groupId, 5000);
    const seen = new Map<string, number>();
    for (const { code } of codes) for (const character of code) seen.set(character, (seen.get(character) ?? 0) + 1);
    expect(seen.size).toBe(32);
    // 50,000 characters over 32: 1,562 each on average; a biased draw (a modulo of a byte) would push some far from it.
    for (const count of seen.values()) expect(count).toBeGreaterThan(1300);
    for (const count of seen.values()) expect(count).toBeLessThan(1830);
  });

  it('keys a code with the secret: a plain hash of it, or a hash under another key, is not what is stored', async () => {
    const { codes } = await store.codes.mint(groupId, 1);
    const [minted] = codes;
    if (minted === undefined) throw new Error('no code minted');
    expect(minted.codeKey).toBe(createHmac('sha256', KEY_1).update(`${groupId}\nbearer code\n${minted.code}`).digest('hex'));
    expect(minted.codeKey).not.toBe(createHmac('sha256', identityKeySecret).update(`${groupId}\nbearer code\n${minted.code}`).digest('hex'));
    expect(minted.codeKey).not.toBe(sha256Hex(minted.code));
    for (const message of [minted.code, `${groupId}\n${minted.code}`, `${groupId}\nbearer code\n${minted.code}`]) {
      expect(minted.codeKey).not.toBe(createHmac('sha256', KEY_2).update(message).digest('hex'));
      expect(minted.codeKey).not.toBe(sha256Hex(message));
    }
    // The same code in another group has another key: a leaked index of one group says nothing of the other.
    const other = storeWith({ mintWith: 1, keys: new Map([[1, KEY_1]]) });
    await append(store, [printed(1, 1, [minted.codeKey])]);
    expect(await other.codes.resolve(groupId, minted.code)).toEqual({ batchId: uuid7(7, 1), serial: 1 });
    expect(await other.codes.resolve(otherGroupId, minted.code)).toBeNull();
    const anotherKey = storeWith({ mintWith: 1, keys: new Map([[1, KEY_2]]) });
    expect(await anotherKey.codes.resolve(groupId, minted.code)).toBeNull();
  });

  it('indexes the keys of an event in the transaction that appends it, and resolves a code to what it names', async () => {
    const { keyId, codes } = await store.codes.mint(groupId, 3);
    await append(store, [printed(1, keyId, codes.map((minted) => minted.codeKey))]);
    expect(await indexRows()).toHaveLength(3);
    expect(await store.codes.resolve(groupId, codes[1]?.code ?? '')).toEqual({ batchId: uuid7(7, 1), serial: 2 });
    expect(await store.codes.resolve(groupId, '0000000000')).toBeNull();
  });

  it('leaves no index row when the transaction of the append rolls back', async () => {
    const { keyId, codes } = await store.codes.mint(groupId, 2);
    await expect(
      store.withGroupStream(groupId, async (tx) => {
        await tx.append([printed(1, keyId, codes.map((minted) => minted.codeKey))]);
        throw new Error('after the append');
      }),
    ).rejects.toThrow('after the append');
    expect(await indexRows()).toEqual([]);
    expect(await store.codes.resolve(groupId, codes[0]?.code ?? '')).toBeNull();
  });

  it('refuses a key the index already holds, and the events of that append with it', async () => {
    const { keyId, codes } = await store.codes.mint(groupId, 2);
    const keys = codes.map((minted) => minted.codeKey);
    await append(store, [printed(1, keyId, keys)]);
    await expect(append(store, [printed(2, keyId, [keys[0] ?? ''])])).rejects.toThrow();
    expect(await store.readStream(groupId, 0, 10)).toHaveLength(1);
    expect(await indexRows()).toHaveLength(2);
  });

  it('still resolves a code made under an older key while that key is held, and no longer once it is retired', async () => {
    const { keyId, codes } = await store.codes.mint(groupId, 1);
    const [old] = codes;
    if (old === undefined) throw new Error('no code minted');
    await append(store, [printed(1, keyId, [old.codeKey])]);

    const rotated = storeWith({ mintWith: 2, keys: new Map([[1, KEY_1], [2, KEY_2]]) });
    const fresh = await rotated.codes.mint(groupId, 1);
    expect(fresh.keyId).toBe(2);
    await append(rotated, [printed(2, fresh.keyId, fresh.codes.map((minted) => minted.codeKey))]);
    expect(await rotated.codes.resolve(groupId, old.code)).toEqual({ batchId: uuid7(7, 1), serial: 1 });
    expect(await rotated.codes.resolve(groupId, fresh.codes[0]?.code ?? '')).toEqual({ batchId: uuid7(7, 2), serial: 1 });

    const retired = storeWith({ mintWith: 2, keys: new Map([[2, KEY_2]]) });
    expect(await retired.codes.resolve(groupId, old.code)).toBeNull();
    expect(await retired.codes.resolve(groupId, fresh.codes[0]?.code ?? '')).toEqual({ batchId: uuid7(7, 2), serial: 1 });
  });

  it('rebuilds a lost index from the events, row for row', async () => {
    const { keyId, codes } = await store.codes.mint(groupId, 4);
    await append(store, [printed(1, keyId, codes.map((minted) => minted.codeKey))]);
    const before = await indexRows();
    await sql.query('delete from code_index');
    expect(await store.codes.resolve(groupId, codes[0]?.code ?? '')).toBeNull();
    expect(await store.codes.reindex()).toBe(4);
    expect(await indexRows()).toEqual(before);
    expect(await store.codes.reindex()).toBe(0);
  });

  it('drops the index rows of an event a purge deletes', async () => {
    const { keyId, codes } = await store.codes.mint(groupId, 2);
    const kept = await store.codes.mint(groupId, 1);
    await append(store, [printed(1, keyId, codes.map((minted) => minted.codeKey)), printed(2, kept.keyId, kept.codes.map((minted) => minted.codeKey))]);
    await store.purge(groupId, (events) => ({ eventIds: events.filter((event) => event.eventId === uuid7(5, 1)).map((event) => event.eventId), ids: [] }));
    expect(await store.codes.resolve(groupId, codes[0]?.code ?? '')).toBeNull();
    expect(await store.codes.resolve(groupId, kept.codes[0]?.code ?? '')).toEqual({ batchId: uuid7(7, 2), serial: 1 });
  });

  it('mints and resolves nothing when no key is set', async () => {
    const bare = storeWith();
    await expect(bare.codes.mint(groupId, 1)).rejects.toThrow(/no bearer code key/);
    await expect(bare.codes.resolve(groupId, '7K2M9QX4TB')).rejects.toThrow(/no bearer code key/);
  });
});

describe('GroupRuntime with bearer codes', () => {
  it('mints the codes of a command, gives them in its answer, and stores only their keys', async () => {
    const answer = accepted(await print(3));
    expect(answer.minted).toHaveLength(3);
    for (const code of answer.minted ?? []) expect(code).toMatch(BEARER_CODE_PATTERN);
    const payload = answer.events[0]?.payload as { keyId: number; tickets: { serial: number; codeKey: string }[] };
    expect(payload.keyId).toBe(1);
    expect(payload.tickets.map((ticket) => ticket.serial)).toEqual([1, 2, 3]);
    // The nth code given is the nth ticket's: its key, under the secret, is the one the event holds.
    const resolved = await Promise.all((answer.minted ?? []).map((code) => store.codes.resolve(groupId, code)));
    expect(resolved.map((ref) => ref?.['serial'])).toEqual([1, 2, 3]);
  });

  it('throws away keys a caller sends in the sealed field', async () => {
    const theirs = 'ab'.repeat(32);
    const answer = accepted(await print(2, { minted: { keyId: 1, keys: [theirs, 'cd'.repeat(32)] } }));
    const payload = answer.events[0]?.payload as { tickets: { codeKey: string }[] };
    expect(payload.tickets.map((ticket) => ticket.codeKey)).not.toContain(theirs);
    expect(answer.minted).toHaveLength(2);
    expect((await indexRows()).map((row) => row.code_key)).not.toContain(theirs);
  });

  it('gives the codes once: a retry of the command id answers its events and no code', async () => {
    const commandId = uuid7(9, 1);
    const first = accepted(await print(2, {}, commandId));
    const retry = accepted(await print(2, {}, commandId));
    expect(first.minted).toHaveLength(2);
    expect(retry.minted).toBeUndefined();
    expect(retry.events.map((event) => event.eventId)).toEqual(first.events.map((event) => event.eventId));
    expect(await indexRows()).toHaveLength(2);
  });

  it('mints nothing for a body that asks for no code', async () => {
    const answer = accepted(await print(2, { coded: false }));
    expect(answer.minted).toBeUndefined();
    expect(await indexRows()).toEqual([]);
  });

  it('swaps a scanned code for the ticket it names, read with or without the prefix', async () => {
    const [first, second] = accepted(await print(2)).minted ?? [];
    if (first === undefined || second === undefined) throw new Error('two codes expected');
    const serialOf = (outcome: Outcome) => (accepted(outcome).events[0]?.payload as { serial: number }).serial;
    expect(serialOf(await hold({ code: `${TICKET_PREFIX}${first}` }))).toBe(1);
    expect(serialOf(await hold({ code: second }))).toBe(2);
  });

  it('hashes the ten characters exactly as sent: small letters or a look-alike letter name no ticket, and hold none', async () => {
    // A code with a letter, a 1 and a 0, so each spelling below differs from it.
    let code = '';
    while (!(/[A-Z]/.test(code) && code.includes('1') && code.includes('0'))) [code = ''] = accepted(await print(1)).minted ?? [];
    for (const spelling of [code.toLowerCase(), code.replace(/1/g, 'I'), code.replace(/1/g, 'L'), code.replace(/0/g, 'O'), ` ${code}`, `${TICKET_PREFIX.toLowerCase()}${code}`]) {
      expect(await hold({ code: spelling })).toMatchObject({ outcome: 'refused', refusal: 'unknown code' });
    }
    expect(await hold({ code: `${TICKET_PREFIX}${code}` })).toMatchObject({ outcome: 'accepted' });
  });

  it('refuses a code the index does not hold, and a ticket a caller names without a code', async () => {
    const answer = accepted(await print(1));
    const batchId = (answer.events[0]?.payload as { batchId: string }).batchId;
    expect(await hold({ code: `${TICKET_PREFIX}0000000000` })).toMatchObject({ outcome: 'refused', refusal: 'unknown code' });
    expect(await hold({ code: 'not a code' })).toMatchObject({ outcome: 'refused', refusal: 'unknown code' });
    // The sealed field is the cloud's: naming a real ticket in it, with no code, holds nothing.
    expect(await hold({ ticket: { batchId, serial: 1 } })).toMatchObject({ outcome: 'refused', refusal: 'unknown code' });
    expect(await hold({ ticket: { batchId, serial: 1 }, code: `${TICKET_PREFIX}0000000000` })).toMatchObject({ outcome: 'refused', refusal: 'unknown code' });
    expect(await hold({ code: answer.minted?.[0] })).toMatchObject({ outcome: 'accepted' });
  });

  it("refuses a code the index holds for another kind of thing: what it names does not fit the command's field, so it resolves to null", async () => {
    const [code] = accepted(await print(1)).minted ?? [];
    if (code === undefined) throw new Error('one code expected');
    await sql.query(`update code_index set ref = '{"billId":"${uuid7(8, 1)}"}'::jsonb`);
    expect(await store.codes.resolve(groupId, code)).toEqual({ billId: uuid7(8, 1) });
    expect(await hold({ code: `${TICKET_PREFIX}${code}` })).toMatchObject({ outcome: 'refused', refusal: 'unknown code' });
  });

  it('keeps no code anywhere: not in an event, an outcome row, a projection row or the index, in clear or as a plain hash', async () => {
    const codes = accepted(await print(3)).minted ?? [];
    await hold({ code: `${TICKET_PREFIX}${codes[0] ?? ''}` });
    await hold({ code: `${TICKET_PREFIX}${codes[0] ?? ''}` });
    await hold({ code: `${TICKET_PREFIX}ZZZZZZZZZZ` });
    const stored = await everythingStored();
    expect(stored).toContain('tickets printed');
    expect(stored).toContain('already held');
    for (const code of [...codes, 'ZZZZZZZZZZ']) {
      expect(stored).not.toContain(code);
      expect(stored.toUpperCase()).not.toContain(code);
      expect(stored).not.toContain(sha256Hex(code));
      expect(stored).not.toContain(Buffer.from(code).toString('hex'));
      expect(stored).not.toContain(Buffer.from(code).toString('base64'));
    }
    const outcomes = await runtime.outcomes(groupId, staff, {});
    expect(JSON.stringify(outcomes)).not.toContain(codes[0]);
  });

  it('does not start when a command resolves a code into a field its schema cannot check', () => {
    const { bearerCodes } = cloakroom;
    if (bearerCodes === undefined) throw new Error('the cloakroom has no bearer codes');
    const held: AnyFeature = { ...cloakroom, bearerCodes: { ...bearerCodes, resolve: (bearerCodes.resolve ?? []).map((resolve) => ({ ...resolve, into: 'held' })) } };
    const unchecked: Registry = { ...registry, features: registry.features.map((feature) => (feature === cloakroom ? held : feature)) };
    expect(() => groupRuntime({ store, registry: unchecked, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER } })).toThrow(/'hold ticket' names 'held' for the cloud to fill or empty/);
  });

  it('answers an error, and stores nothing, when a feature asks for codes and no key is set', async () => {
    const bare = storeWith();
    const keyless = groupRuntime({ store: bare, registry, ids, clock, devOwner: { groupId, staffId: FIXTURE_OWNER } });
    await expect(keyless.execute(groupId, staff, { kind: 'print tickets', body: { count: 1 } })).rejects.toThrow(/no bearer code key/);
    expect(await bare.readStream(groupId, 0, 10)).toEqual([]);
    // A command with no bearer code is served as before.
    expect(await keyless.execute(groupId, staff, { kind: 'print tickets', body: { count: 1, coded: false } })).toMatchObject({ outcome: 'accepted' });
  });
});

describe('the cloud over HTTP', () => {
  const token = `bearer-codes-test-${'t'.repeat(16)}`;
  const staffId = FIXTURE_OWNER;
  let cloud: Cloud;
  afterEach(async () => {
    await cloud.close();
  });
  const post = async (name: string, body: unknown, headers: Record<string, string> = {}) => {
    const response = await cloud.app.request(`/api/g/${groupId}/cloakroom/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers } });
    return (await response.json()) as { readonly result: { readonly outcome: string; readonly minted?: readonly string[]; readonly events?: readonly { readonly payload: Record<string, unknown> }[] } };
  };

  it('answers the minted codes to the request that made them, once, and takes one back as a scan', async () => {
    cloud = await buildCloud({ registry, identityKeySecret, cardCodeKeys: { mintWith: 1, keys: new Map([[1, KEY_1]]) }, staffDevToken: { token, staffId, groupId }, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
    const commandId = uuid7(9, 2);
    const first = await post('print-tickets', { count: 2 }, { 'command-id': commandId });
    expect(first.result.outcome).toBe('accepted');
    expect(first.result.minted).toHaveLength(2);
    const retry = await post('print-tickets', { count: 2 }, { 'command-id': commandId });
    expect(retry.result.outcome).toBe('accepted');
    expect(retry.result.minted).toBeUndefined();
    const held = await post('hold-ticket', { code: `${TICKET_PREFIX}${first.result.minted?.[1] ?? ''}` });
    expect(held.result.events?.[0]?.payload).toMatchObject({ serial: 2 });
  });
});
