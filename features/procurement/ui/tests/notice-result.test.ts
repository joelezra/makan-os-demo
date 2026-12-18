import { describe, expect, it } from 'vitest';
import { noticeResult } from '../strings.ts';

describe("the messages log's result", () => {
  it('reads a message the provider gave no answer for in time as possibly gone, not as not sent', () => {
    expect(noticeResult({ channel: 'email', reason: 'timed out' })).toEqual({ sent: false, words: 'No answer in time: it may have gone' });
    expect(noticeResult({ channel: 'whatsapp', reason: 'timed out' })).toEqual({ sent: false, words: 'No answer in time: it may have gone' });
  });

  it('reads a timeout before any contact was named as not sent, since nothing went', () => {
    expect(noticeResult({ channel: null, reason: 'timed out' })).toEqual({ sent: false, words: 'Not sent: it took too long' });
  });

  it('reads a sent message as sent, and a refusal with its reason', () => {
    expect(noticeResult({ channel: 'email', reason: null })).toEqual({ sent: true, words: 'Sent' });
    expect(noticeResult({ channel: 'email', reason: 'service down' })).toEqual({ sent: false, words: 'Not sent: the service was down' });
  });
});
