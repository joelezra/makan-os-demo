import { describe, expect, it } from 'vitest';
import { CrewMemberId, GroupId } from '@makan/contracts';
import { authenticate, devTokenSessions } from '../src/auth/actor.ts';

const group = GroupId.parse('01a26d5a-0000-7000-8000-000000000001');
const otherGroup = GroupId.parse('01a26d5a-0000-7000-8000-000000000002');
const aina = CrewMemberId.parse('01a26d5a-0000-7000-8000-0000000000a1');
const held = new Map([[`${group}:aina-pass`, aina]]);
const auth = authenticate({ sessions: devTokenSessions(undefined), crewOf: (groupId, pass) => Promise.resolve(held.get(`${groupId}:${pass}`) ?? null) });
const request = (authorization: string) => new Request('http://cloud.test/api/g/x/till/clock-in', { method: 'POST', headers: { authorization } });

describe('a crew pass', () => {
  it('is the crew actor holding it in its group', async () => {
    expect(await auth(request('Crew aina-pass'), group)).toEqual({ actor: { kind: 'crew', crewMemberId: aina } });
  });

  it('is refused once replaced or ended, or in another group', async () => {
    expect(await auth(request('Crew old-pass'), group)).toEqual({ refused: 'unknown crew pass' });
    expect(await auth(request('Crew aina-pass'), otherGroup)).toEqual({ refused: 'unknown crew pass' });
  });

  it('is refused where the cloud has no crew pass to look it up in', async () => {
    const without = authenticate({ sessions: devTokenSessions(undefined) });
    expect(await without(request('Crew aina-pass'), group)).toEqual({ refused: 'unknown crew pass' });
  });
});
