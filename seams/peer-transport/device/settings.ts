import { z } from 'zod';
import { StationId } from '@makan/contracts';
import type { PeerAddress } from './line.ts';

/** The port every station takes peer frames on, unless its binding names another. */
export const PEER_PORT = 47411;

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

const Port = z.coerce.number().int().min(1024).max(65_535);

/** One peer as `<station>=<IPv4>[:<port>]`: an address literal, so a station never resolves a name on the shop LAN. */
function peerOf(text: string): readonly [StationId, PeerAddress] | undefined {
  const [station = '', at = '', ...extra] = text.split('=');
  const [host = '', port, ...extraPort] = at.split(':');
  if (extra.length > 0 || extraPort.length > 0) return undefined;
  const id = StationId.safeParse(station);
  const parsedPort = Port.safeParse(port ?? PEER_PORT);
  if (!id.success || !IPV4.test(host) || !parsedPort.success) return undefined;
  return [id.data, { host, port: parsedPort.data }];
}

/**
 * The LAN adapter's settings, from the station's claimed binding (pickAdapter
 * hands them over):
 *
 *   PEER_LAN_PEERS  each peer at the outlet and its DHCP-reserved address,
 *                   comma-separated: `kds-1=192.168.1.20,u2=192.168.1.12`
 *   PEER_LAN_PORT   the port this station listens on (PEER_PORT if unset)
 *   PEER_LAN_KEY    the outlet's LAN key, 32 bytes as 64 hex digits: every
 *                   request and answer carries a MAC under it, so a device
 *                   that is not a station of this outlet can neither add a
 *                   ticket nor answer for the KDS
 */
export const LanSettings = z
  .object({
    PEER_LAN_PEERS: z
      .string()
      .min(1)
      .transform((text, context): ReadonlyMap<StationId, PeerAddress> => {
        const peers = new Map<StationId, PeerAddress>();
        for (const part of text.split(',')) {
          const peer = peerOf(part.trim());
          if (peer === undefined) {
            context.addIssue({ code: 'custom', message: `PEER_LAN_PEERS: '${part.trim()}' is not <station>=<IPv4>[:<port>]` });
            return z.NEVER;
          }
          if (peers.has(peer[0])) {
            context.addIssue({ code: 'custom', message: `PEER_LAN_PEERS: '${peer[0]}' is named twice` });
            return z.NEVER;
          }
          peers.set(...peer);
        }
        return peers;
      }),
    PEER_LAN_PORT: Port.default(PEER_PORT),
    PEER_LAN_KEY: z.string().regex(/^[0-9a-f]{64}$/, 'PEER_LAN_KEY is 64 hex digits (32 bytes)'),
  })
  .transform((env) => ({ peers: env.PEER_LAN_PEERS, port: env.PEER_LAN_PORT, key: env.PEER_LAN_KEY }));
export type LanSettings = z.infer<typeof LanSettings>;
