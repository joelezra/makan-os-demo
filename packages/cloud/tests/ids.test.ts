import { describe, expect, it } from 'vitest';
import { CommandId, EventId } from '@makan/contracts';
import { idMinter } from '../src/ids.ts';

describe('idMinter', () => {
  const ids = idMinter();

  it('mints UUIDv7 event and command ids that sort by creation', async () => {
    const first = ids.eventId();
    await new Promise((resolve) => setTimeout(resolve, 2));
    const second = ids.eventId();
    expect(EventId.safeParse(first).success).toBe(true);
    expect(CommandId.safeParse(ids.commandId()).success).toBe(true);
    expect(first < second).toBe(true);
    expect(new Set(Array.from({ length: 1000 }, () => ids.commandId())).size).toBe(1000);
  });

  it('derives the same command id from the same (namespace, name), another from another, always a valid command id', () => {
    const a = ids.derivedCommandId('answer-bell', '0192a1b2-0000-7000-8000-000000000001');
    expect(ids.derivedCommandId('answer-bell', '0192a1b2-0000-7000-8000-000000000001')).toBe(a);
    expect(ids.derivedCommandId('answer-bell', '0192a1b2-0000-7000-8000-000000000002')).not.toBe(a);
    expect(ids.derivedCommandId('another-process', '0192a1b2-0000-7000-8000-000000000001')).not.toBe(a);
    expect(CommandId.safeParse(a).success).toBe(true);
  });
});
