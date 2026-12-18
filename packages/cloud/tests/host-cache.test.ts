import { describe, expect, it } from 'vitest';
import { GroupId } from '@makan/contracts';
import { HOST_CACHE_MS, cachedGroupOf } from '../src/http/hosts.ts';

const kampongMala = GroupId.parse('0192a1b2-0000-7000-8000-000000000001');

describe('cachedGroupOf', () => {
  it('reads a host once per HOST_CACHE_MS, held or not, and reads it again once that has passed', async () => {
    let now = 0;
    let holder: GroupId | null = kampongMala;
    const asked: string[] = [];
    const groupOf = cachedGroupOf((host) => {
      asked.push(host);
      return Promise.resolve(host === 'member.kampongmalamy.com' ? holder : null);
    }, () => now);

    expect(await groupOf('member.kampongmalamy.com')).toBe(kampongMala);
    expect(await groupOf('makan.example')).toBeNull();
    holder = null;
    now = HOST_CACHE_MS - 1;
    expect(await groupOf('member.kampongmalamy.com')).toBe(kampongMala);
    expect(await groupOf('makan.example')).toBeNull();
    expect(asked).toEqual(['member.kampongmalamy.com', 'makan.example']);

    now = HOST_CACHE_MS;
    expect(await groupOf('member.kampongmalamy.com')).toBeNull();
    expect(asked).toEqual(['member.kampongmalamy.com', 'makan.example', 'member.kampongmalamy.com']);
  });

  it('keeps at most a bounded number of hosts, dropping the oldest first', async () => {
    const asked: string[] = [];
    const groupOf = cachedGroupOf((host) => {
      asked.push(host);
      return Promise.resolve(null);
    }, () => 0);
    for (let n = 0; n <= 1_000; n += 1) await groupOf(`h${String(n)}.example`);
    await groupOf('h1000.example');
    await groupOf('h0.example');
    expect(asked.slice(-1)).toEqual(['h0.example']);
    expect(asked).toHaveLength(1_002);
  });
});
