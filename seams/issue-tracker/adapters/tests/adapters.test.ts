import { describe, expect, it } from 'vitest';
import { githubAdapter } from '../github.ts';
import { adapters } from '../index.ts';

const request = { title: '[bug] It broke', body: 'It broke', labels: ['report', 'bug'], linkPath: '/g/x/items?item=y', idempotencyKey: 'e1' };

function fakeGithub(answer: (call: number) => Response | 'throw') {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({ url: url instanceof Request ? url.url : url.toString(), init: init ?? {} });
    const answered = answer(calls.length);
    return answered === 'throw' ? Promise.reject(new TypeError('fetch failed')) : Promise.resolve(answered);
  };
  return { calls, fetch };
}

const created = () => new Response(JSON.stringify({ number: 41, html_url: 'https://github.com/joelezra/makan-os/issues/41' }), { status: 201 });

describe('issue tracker adapters: settings', () => {
  it('github needs a token and the app address; the repository defaults to joelezra/makan-os', () => {
    expect(adapters.real['github']?.fromEnv({})).toEqual({ ok: false, problems: ['needs GITHUB_TOKEN, APP_URL'] });
    expect(adapters.real['github']?.fromEnv({ GITHUB_TOKEN: 't', APP_URL: 'https://staging.makan.example' })).toMatchObject({ ok: true });
  });

  it('off needs nothing, answers not configured, and is the default outside local and test', async () => {
    const off = adapters.real['off']?.fromEnv({});
    expect(adapters.outsideDev).toBe('off');
    expect(off?.ok === true ? await off.adapter.open(request) : undefined).toEqual({ status: 'not opened', reason: 'not configured' });
  });
});

describe('github adapter', () => {
  const config = (fetch: typeof globalThis.fetch) => ({ repository: 'joelezra/makan-os', token: 'tok', appUrl: new URL('https://staging.makan.example'), fetch });

  it('posts the issue with the link back and reads its number and address', async () => {
    const github = fakeGithub(created);
    expect(await githubAdapter(config(github.fetch)).open(request)).toEqual({ status: 'opened', number: 41, url: 'https://github.com/joelezra/makan-os/issues/41' });
    const [call] = github.calls;
    expect(call?.url).toBe('https://api.github.com/repos/joelezra/makan-os/issues');
    expect(new Headers(call?.init.headers).get('authorization')).toBe('Bearer tok');
    expect(JSON.parse(call?.init.body as string)).toEqual({ title: '[bug] It broke', body: 'It broke\n\n[Open the item in makan-os](https://staging.makan.example/g/x/items?item=y)', labels: ['report', 'bug'] });
  });

  it('opens one issue per idempotency key', async () => {
    const github = fakeGithub(created);
    const adapter = githubAdapter(config(github.fetch));
    await adapter.open(request);
    await adapter.open(request);
    expect(github.calls).toHaveLength(1);
  });

  it('reads a refusal, a server error and a network failure, and remembers none', async () => {
    const answers = [new Response('{}', { status: 401 }), new Response('{}', { status: 502 })];
    const github = fakeGithub((call) => answers[call - 1] ?? 'throw');
    const adapter = githubAdapter(config(github.fetch));
    expect(await adapter.open(request)).toEqual({ status: 'not opened', reason: 'tracker refused' });
    expect(await adapter.open(request)).toEqual({ status: 'not opened', reason: 'tracker down' });
    expect(await adapter.open(request)).toEqual({ status: 'not opened', reason: 'tracker down' });
  });
});
