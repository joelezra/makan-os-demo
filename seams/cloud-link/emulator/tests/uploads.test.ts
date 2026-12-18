import { describe, expect, it } from 'vitest';
import { Instant, Sequence, StationStream, type StreamBatch } from '@makan/contracts';
import { cloudLinkEmulator } from '../index.ts';

const batch = (after: Sequence | 0): StreamBatch => ({ stream: StationStream.parse('u1@1'), after, forgotten: 0, events: [], senderClock: Instant.parse('2026-11-19T09:00:00+08:00'), unsent: 0, oldestUnsentAt: null });

/** An emulated cloud that holds every batch it is given, and answers how far it holds the stream. */
function cloud() {
  const link = cloudLinkEmulator();
  const landed: (Sequence | 0)[] = [];
  link.answerUploads((sent) => {
    landed.push(sent.after);
    return { status: 'held', cursor: sent.after };
  });
  return { link, landed };
}

describe('the cloud link emulator, uploading', () => {
  it('hands an upload to the cloud a test gave it, and answers as that cloud does', async () => {
    const { link, landed } = cloud();
    expect(await link.upload(batch(Sequence.parse(3)))).toEqual({ status: 'held', cursor: 3 });
    expect(landed).toEqual([3]);
  });

  it('with no cloud given, every upload is unreachable, and a reset forgets the one given', async () => {
    expect(await cloudLinkEmulator().upload(batch(0))).toMatchObject({ status: 'unreachable' });
    const { link } = cloud();
    link.reset();
    expect(await link.upload(batch(0))).toMatchObject({ status: 'unreachable' });
  });

  it('offline: nothing reaches the cloud; unknown: the cloud does not know the login; replaced: an old login still uploads', async () => {
    const { link, landed } = cloud();
    link.arm('offline');
    expect(await link.upload(batch(0))).toEqual({ status: 'unreachable', cause: 'no network (emulated)' });
    link.arm('unknown');
    expect(await link.upload(batch(0))).toEqual({ status: 'unknown' });
    expect(landed).toEqual([]);
    link.arm('replaced');
    expect(await link.upload(batch(0))).toEqual({ status: 'held', cursor: 0 });
    expect(landed).toEqual([0]);
  });
});
