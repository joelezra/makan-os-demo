import { afterEach, describe, expect, it, vi } from 'vitest';
import { relayWire, type DemoMessage } from '../demo-link.ts';

/** A stand-in for the WebSocket a device opens to the laptop's relay: what it sent, and the relay's side to drive. */
class FakeSocket {
  static readonly OPEN = 1;
  static opened: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }
  send(frame: string) {
    this.sent.push(frame);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const batch: DemoMessage = { kind: 'batch', id: 'b1', to: 'kds-1' as never, batch: { from: 'u1' as never, forgotten: 0, events: [] } };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  FakeSocket.opened = [];
});

describe('a device on the demo relay', () => {
  it('sends each message as a JSON frame once joined, and drops one sent before: its batch reads unreachable and is sent again', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const wire = relayWire('ws://127.0.0.1:8787/?key=k', 'u1' as never);
    const [socket] = FakeSocket.opened;
    wire.send(batch);
    expect(socket?.sent).toEqual([]);
    if (socket !== undefined) socket.readyState = FakeSocket.OPEN;
    wire.send(batch);
    expect(socket?.sent.map((frame) => JSON.parse(frame) as unknown)).toEqual([batch]);
  });

  it('joins the relay as its station, with the key it was given', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    relayWire('ws://127.0.0.1:8787/?key=k', 'kds-1' as never);
    expect(FakeSocket.opened[0]?.url).toBe('ws://127.0.0.1:8787/?key=k&station=kds-1');
  });

  it('hands on what the relay passes, and nothing that is not a demo message', () => {
    vi.stubGlobal('WebSocket', FakeSocket);
    const heard: DemoMessage[] = [];
    relayWire('ws://127.0.0.1:8787/?key=k', 'u1' as never).receive((message) => heard.push(message));
    const socket = FakeSocket.opened[0];
    for (const data of [JSON.stringify(batch), 'not json', '{"kind":"order"}', '{"kind":"answer"}']) socket?.onmessage?.({ data });
    expect(heard).toEqual([batch]);
  });

  it('joins again a second after the relay goes away, until it is closed', () => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
    const wire = relayWire('ws://127.0.0.1:8787/?key=k', 'u1' as never);
    FakeSocket.opened[0]?.close();
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.opened).toHaveLength(2);
    wire.close();
    vi.advanceTimersByTime(5_000);
    expect(FakeSocket.opened).toHaveLength(2);
  });
});
