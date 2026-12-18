import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { GROUP_KIND, GroupId, Phone, accept, buildRegistry, declareFeature, deciderFor, defineCommand, defineEvent, defineFeature, type Instant } from '@makan/contracts';
import { reveal } from '@makan/contracts/reveal';
import { buildCloud, errorReportLine, type Cloud } from '../src/main.ts';
import { FIXTURE_OWNER } from '@makan/contracts/testing';

/** A fresh PGlite per test (auth.test.ts): 15 s, not 5 s; at load 35 one took 5.7 s (2026-11-23). */
vi.setConfig({ testTimeout: 15_000, hookTimeout: 15_000 });

/**
 * Every unexpected server error is one JSON line Google Cloud Error Reporting
 * reads off Cloud Run's log (a ReportedErrorEvent), and no line carries a
 * personal value: the fault below echoes the caller's phone into its message,
 * as a library that quotes its input would.
 */
const groupId = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');
const staffId = FIXTURE_OWNER;
const TOKEN = 'error-reporting-test-token-0000000000000';
const PHONE = '+60123456789';
const PHONE_DIGITS = ['60123456789', '123456789', '0123 4567 89', '012-345-6789', '6012-34-56789', '6012-34-56 789'];

const Trip = defineCommand({ kind: 'trip', intent: 'Fixture: a command whose decider throws, quoting the phone.', actorKinds: ['staff', 'system'], schema: z.object({ phone: Phone }) });
const Knock = defineCommand({ kind: 'knock', intent: 'Fixture: a command that is accepted.', actorKinds: ['staff'], schema: z.object({}) });
const Knocked = defineEvent({ kind: 'knocked', version: 1, intent: 'Someone knocked.', payload: z.object({}), traits: GROUP_KIND });
const faultyDeclared = declareFeature([Trip, Knock] as const, [Knocked] as const)({
  name: 'faulty',
  pillar: 'none',
  intent: 'Fixture: a fault on demand.',
  commands: { trip: { command: Trip, emits: [], refuses: [] }, knock: { command: Knock, emits: ['knocked'], refuses: [] } },
  events: { knocked: Knocked },
});
const faultyDecider = deciderFor<typeof faultyDeclared>();
const faulty = defineFeature(faultyDeclared, {
  decider: faultyDecider.define({
    trip: faultyDecider.on('trip', {
      load: () => ({}),
      decide: (_state, command) => {
        throw new Error(`no line for ${reveal(command.body.phone)} (spaced 0123 4567 89, dashed 012-345-6789, date-shaped 6012-34-56789 and 6012-34-56 789)`);
      },
    }),
    knock: faultyDecider.on('knock', { load: () => ({}), decide: () => accept([Knocked.emit({}, {})]) }),
  }),
  records: [],
  projections: [],
  processes: [],
  schedules: [{ name: 'faulty trip', intent: 'Fixture: a schedule whose command throws.', everyMinutes: 1, commands: (at: Instant) => [{ kind: 'trip', body: { phone: PHONE }, key: at.slice(0, 10) }] }],
  seams: [],
  consumes: [],
});
const registry = buildRegistry([faulty]);

/** Google Cloud Error Reporting's format for a log entry (cloud.google.com/error-reporting/docs/formatting-error-messages). */
const ReportedErrorEvent = z.object({
  severity: z.literal('ERROR'),
  '@type': z.literal('type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedErrorEvent'),
  serviceContext: z.object({ service: z.string().min(1), version: z.string().min(1) }),
  // A stack trace: its first line names the error, the next ones its frames.
  message: z.string().regex(/^\w*Error\b.*\n\s+at /),
  context: z.object({ httpRequest: z.object({ method: z.string(), url: z.string(), responseStatusCode: z.number() }).optional() }).optional(),
});

let cloud: Cloud;
let written: string[];

beforeEach(async () => {
  written = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    written.push(String(chunk));
    return true;
  });
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    written.push(args.map(String).join(' '));
  });
  cloud = await buildCloud({ registry, identityKeySecret: new TextEncoder().encode('error-reporting-secret'), staffDevToken: { token: TOKEN, staffId, groupId }, service: 'makan-staging', revision: 'makan-staging-00123-abc', wakeDispatcher: false, passwordCost: { N: 2 ** 10, r: 8, p: 1 } });
});
afterEach(async () => {
  await cloud.close();
  vi.restoreAllMocks();
});

const reports = () => written.flatMap((line) => line.split('\n')).filter((line) => line.includes('ReportedErrorEvent')).map((line) => ReportedErrorEvent.parse(JSON.parse(line)));
const expectNoPhone = () => {
  const all = written.join('');
  for (const digits of PHONE_DIGITS) expect(all).not.toContain(digits);
};

describe('error reporting', () => {
  it('a command that fails carrying a phone answers 500 and writes one Error Reporting line with no phone digits', async () => {
    const response = await cloud.app.request(`/api/g/${groupId}/faulty/trip?phone=${encodeURIComponent(PHONE)}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ phone: PHONE }),
    });
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Internal Server Error');
    const [report, ...more] = reports();
    expect(more).toEqual([]);
    expect(report).toMatchObject({ serviceContext: { service: 'makan-staging', version: 'makan-staging-00123-abc' }, context: { httpRequest: { method: 'POST', url: '/api/g/:groupId/:feature/:command', responseStatusCode: 500 } } });
    expect(report?.message).toMatch(/^Error: no line for /);
    expectNoPhone();
  });

  it('a schedule step that fails carrying a phone writes one Error Reporting line with no phone digits, and the poll goes on', async () => {
    await cloud.runtime.execute(groupId, { kind: 'staff', staffId, role: 'owner' }, { kind: 'knock', body: {} });
    await cloud.dispatcher.poll();
    const [report, ...more] = reports();
    expect(more).toEqual([]);
    expect(report?.serviceContext).toEqual({ service: 'makan-staging', version: 'makan-staging-00123-abc' });
    expect(report?.message).toMatch(/^Error: no line for /);
    expectNoPhone();
  });
});

describe('error reporting on a crash', () => {
  it('an uncaught exception or an unhandled rejection writes one Error Reporting line, with no phone digits, and exits 1', () => {
    const main = fileURLToPath(new URL('../src/main.ts', import.meta.url));
    for (const fault of [`throw new Error('crash for ${PHONE}')`, `void Promise.reject(new Error('rejected for ${PHONE}'))`]) {
      const run = spawnSync(process.execPath, ['--input-type=module', '-e', `const { reportCrashes } = await import(${JSON.stringify(main)}); reportCrashes({ service: 'makan-staging', version: 'local' }); setTimeout(() => { ${fault}; }, 0);`], { encoding: 'utf8', env: { PATH: process.env['PATH'] } });
      expect(run.status).toBe(1);
      const lines = run.stderr.split('\n').filter((line) => line.trim() !== '');
      expect(lines).toHaveLength(1);
      expect(ReportedErrorEvent.parse(JSON.parse(lines[0] ?? ''))).toMatchObject({ serviceContext: { service: 'makan-staging', version: 'local' } });
      for (const digits of PHONE_DIGITS) expect(run.stderr).not.toContain(digits);
    }
  });

  it('masks phone-shaped digit runs in a message and keeps a UUID and a T-joined ISO timestamp', () => {
    const id = '0192a1b2-0000-7000-8000-000000000001';
    const at = '2026-11-10T12:00:00.000Z';
    const line = ReportedErrorEvent.parse(JSON.parse(errorReportLine(new Error(`order ${id} at ${at} for 6012-34-56789 or 6012-34-56 789`), { service: 'makan-cloud', version: 'local' }, 'test')));
    expect(line.message).toContain(`order ${id} at ${at} for [digits] or [digits]`);
  });

  it('masks a bare date and a birthday-shaped value in a message: a birthday a library quotes is personal', () => {
    const line = ReportedErrorEvent.parse(JSON.parse(errorReportLine(new Error('no member on 2026-11-10 born 1990-05-17'), { service: 'makan-cloud', version: 'local' }, 'test')));
    expect(line.message).toContain('no member on [digits] born [digits]');
    expect(line.message).not.toContain('2026-11-10');
    expect(line.message).not.toContain('1990-05-17');
  });
});
