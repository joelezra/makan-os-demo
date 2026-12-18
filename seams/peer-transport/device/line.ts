/** Where a station takes peer frames on the shop LAN: its DHCP-reserved IPv4 address and the peer port. */
export interface PeerAddress {
  readonly host: string;
  readonly port: number;
}

/**
 * The shop LAN as the LAN adapter reaches it: bytes between stations, one
 * request and one answer per TCP connection, so a Wi-Fi drop or a KDS restart
 * leaves no connection to repair (the next 1 s round connects again). On the
 * wire a request is its length (4 bytes, big-endian) and its bytes, and so is
 * an answer. Nothing here reads a frame: the adapter does. Two lines: the
 * Kotlin module on a station (packages/hardware-android, reached from
 * native.ts) and node:net in the tests.
 */
export interface PeerLine {
  /**
   * Take requests on `port`: each request's bytes go to `onRequest` with the
   * host the socket saw; its bytes go back on the same connection, and null
   * closes it unanswered. A request over `maxRequest` bytes or slower than
   * `requestMs` is closed unread. Returns the stop, which frees the port.
   */
  serve(port: number, limits: { readonly maxRequest: number; readonly requestMs: number }, onRequest: (request: Uint8Array, from: string) => Promise<Uint8Array | null>): () => void;
  /** Send one request to `at` and wait for its answer: `unreachable` on a refused, slow or closed connection, or an answer over `maxAnswer` bytes. */
  exchange(at: PeerAddress, request: Uint8Array, limits: { readonly connectMs: number; readonly totalMs: number; readonly maxAnswer: number }): Promise<Uint8Array | 'unreachable'>;
}
