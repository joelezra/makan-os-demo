import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as joinPath } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupId, Instant, RecordId, StaffId, write } from '@makan/contracts';
import { buildCloud, pgliteSql, type Cloud } from '@makan/cloud';
import { memberRemoval } from '../../domain/index.ts';
import { DEFAULT_CRM_SETTINGS } from '../../domain/values.ts';

const memberRecord = memberRemoval.identity;

const threePgliteBootsAndHttpSignUps = 30_000;
vi.setConfig({ testTimeout: threePgliteBootsAndHttpSignUps, hookTimeout: threePgliteBootsAndHttpSignUps });

const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000011');
const staffId = StaffId.parse('0192a1b2-0000-7000-8000-00000000f011');
const TOKEN = 'wipe-race-test-token';
const manager = { authorization: `Bearer ${TOKEN}` };
const consent = { noticeVersion: DEFAULT_CRM_SETTINGS.noticeVersion, channels: { whatsapp: true, sms: false } };
const aina = { name: 'Aina', gender: 'female', birthday: { day: 3, month: 9 }, yearOfBirth: 1996, language: 'ms' } as const;
const wei = { name: 'Wei', gender: 'male', birthday: { day: 14, month: 7 }, yearOfBirth: 1988, language: 'zh' } as const;
const kim = { name: 'Kim', gender: 'female', birthday: { day: 1, month: 1 }, yearOfBirth: 2000, language: 'en' } as const;

let at = Date.parse('2026-11-11T02:00:00.000Z');
let dataDir: string;
let cloud: Cloud | undefined;
const boot = async () => {
  cloud = await buildCloud({ dataDir, identityKeySecret: new TextEncoder().encode('crm-wipe-race-test-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, clock: () => Instant.parse(new Date((at += 31_000)).toISOString()) });
  return cloud;
};
const shut = async () => {
  await cloud?.close();
  cloud = undefined;
};
beforeEach(async () => {
  dataDir = mkdtempSync(joinPath(tmpdir(), 'makan-wipe-race-'));
  await boot();
});
afterEach(async () => {
  await shut();
  rmSync(dataDir, { recursive: true, force: true });
});

interface Body {
  readonly result: { readonly outcome: string; readonly events?: readonly { kind: string; payload: Record<string, unknown> }[]; readonly revealed?: readonly Record<string, unknown>[] };
}
const command = async (name: string, body: unknown, headers: Record<string, string> = {}): Promise<Body> => {
  if (cloud === undefined) throw new Error('the cloud is shut');
  const response = await cloud.app.request(`/api/g/${groupId}/crm/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } });
  return (await response.json()) as Body;
};

async function join(phone: string, profile: object): Promise<string> {
  if (cloud === undefined) throw new Error('the cloud is shut');
  const started = await command('start-sign-up', { phone, source: 'poster-a' });
  await cloud.dispatcher.runOnce(groupId);
  const { code } = (await (await cloud.app.request(`/__emulator/one-time-code/${encodeURIComponent(phone)}`)).json()) as { code: string };
  const joined = await command('join', { ...profile, challengeId: started.result.events?.[0]?.payload['challengeId'], code, consent });
  const memberId = joined.result.events?.find((event) => event.kind === 'member joined')?.payload['memberId'];
  if (typeof memberId !== 'string') throw new Error(`join refused: ${JSON.stringify(joined.result)}`);
  return memberId;
}

async function onDisk<T>(work: (sql: Awaited<ReturnType<typeof pgliteSql>>) => Promise<T>): Promise<T> {
  const sql = await pgliteSql(dataDir);
  try {
    return await work(sql);
  } finally {
    await sql.end();
  }
}

interface RecordRow {
  readonly record: string;
  readonly id: string;
  readonly data: string | null;
  readonly last_written_at: string;
  readonly erased_at: string | null;
}
async function recordsAndUntouchedTables() {
  return onDisk(async (sql) => ({
    records: await sql.query<RecordRow>('select record, id::text as id, data::text as data, last_written_at::text as last_written_at, erased_at::text as erased_at from records order by record, id'),
    untouched: JSON.stringify({
      events: await sql.query('select event_id::text as id, kind, payload::text as payload from events order by position'),
      rows: await sql.query('select projection, key, row::text as row from projection_rows order by projection, key'),
      outcomes: await sql.query('select position::text as position, row::text as row from command_outcomes order by position'),
      identities: await sql.query("select record, id::text as id, encode(identity_key, 'hex') as key from record_identities order by record, id"),
    }),
  }));
}
const dataOf = (rows: readonly RecordRow[], id: string): Record<string, unknown> | null => {
  const data = rows.find((row) => row.record === memberRecord.name && row.id === id)?.data ?? null;
  return data === null ? null : (JSON.parse(data) as Record<string, unknown>);
};

describe('migration 0011 wipes stored race answers (Eugene and Joel, 2026-11-11), and only them: every other field, write time, erasure, the log, the projections, the outcome log and the identity index stay byte for byte', () => {
  it('removes race from every member record that holds it and changes nothing else; a second migrate changes nothing', async () => {
    const ainaId = await join('+60123456789', aina);
    const weiId = await join('+60123456788', wei);
    const kimId = await join('+60123456787', kim);
    expect((await command('erase-member', { memberId: kimId }, manager)).result.outcome).toBe('accepted');
    await shut();

    const ainaAsSheJoinedWhileSignUpAskedRace = `update records set data = data || '{"race":"malay"}'::jsonb where record = $1 and id = $2::uuid`;
    await onDisk(async (sql) => {
      await sql.query(ainaAsSheJoinedWhileSignUpAskedRace, [memberRecord.name, ainaId]);
      await sql.query('delete from schema_migrations where version = 11');
    });
    const before = await recordsAndUntouchedTables();
    expect(dataOf(before.records, ainaId)?.['race']).toBe('malay');

    await boot();
    await shut();
    const after = await recordsAndUntouchedTables();

    const raceLeft = await onDisk((sql) => sql.query<{ n: number }>("select count(*)::int as n from records where data ? 'race'"));
    expect(Number(raceLeft[0]?.n)).toBe(0);
    const ainaKept = Object.fromEntries(Object.entries(dataOf(before.records, ainaId) ?? {}).filter(([key]) => key !== 'race'));
    expect(dataOf(after.records, ainaId)).toEqual(ainaKept);
    expect(after.records.filter((row) => row.id !== ainaId)).toEqual(before.records.filter((row) => row.id !== ainaId));
    expect(after.records.map(({ record, id, last_written_at, erased_at }) => ({ record, id, last_written_at, erased_at }))).toEqual(
      before.records.map(({ record, id, last_written_at, erased_at }) => ({ record, id, last_written_at, erased_at })),
    );
    expect(dataOf(after.records, kimId)).toBeNull();
    expect(dataOf(after.records, weiId)).toEqual(dataOf(before.records, weiId));
    expect(after.untouched).toBe(before.untouched);
    const applied = await onDisk((sql) => sql.query<{ version: number }>('select version from schema_migrations where version = 11'));
    expect(applied).toHaveLength(1);

    await boot();
    await shut();
    expect(await recordsAndUntouchedTables()).toEqual(after);
  });

  it('after the wipe, a member who had a race and one who never did are revealed as before, and a new member joins', async () => {
    const ainaId = await join('+60123456789', aina);
    const weiId = await join('+60123456788', wei);
    await shut();
    await onDisk(async (sql) => {
      await sql.query(`update records set data = data || '{"race":"chinese"}'::jsonb where record = $1 and id = $2::uuid`, [memberRecord.name, ainaId]);
      await sql.query('delete from schema_migrations where version = 11');
    });
    await boot();

    const page = await command('reveal-member-details', { purpose: 'page', memberIds: [ainaId, weiId] }, manager);
    expect(page.result.revealed).toEqual([
      { memberId: ainaId, gender: 'female', yearOfBirth: 1996, birthMonth: 9 },
      { memberId: weiId, gender: 'male', yearOfBirth: 1988, birthMonth: 7 },
    ]);
    const kimId = await join('+60123456787', kim);
    expect((await command('reveal-member-details', { purpose: 'page', memberIds: [kimId] }, manager)).result.revealed).toEqual([{ memberId: kimId, gender: 'female', yearOfBirth: 2000, birthMonth: 1 }]);
  });

  it('the member record no longer has a race field: a write naming one does not compile, and a stray one is dropped when the record is read or written', () => {
    const id = RecordId.parse('0192a1b2-0000-7000-8000-0000000000aa');
    // @ts-expect-error race left the member record with 0011.
    const set = write(memberRecord, id, { phone: '+60123456789', race: 'malay' }).set;
    expect(memberRecord.schema.parse(set)).not.toHaveProperty('race');
  });
});
