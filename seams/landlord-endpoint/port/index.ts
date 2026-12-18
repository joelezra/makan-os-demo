import { defineSeam } from '@makan/contracts';

/**
 * The landlord endpoint seam: carry one transmission to a landlord's server
 * and read its answer. The feature (features/landlord-feed) owns the figures
 * and renders the exact bytes; an adapter only logs in, posts those bytes and
 * reads what the landlord said. Adapters: the emulator (../emulator), `live`
 * (Tangent's SalesHourly API, ../adapters/tangent.ts) and `off`, picked by
 * LANDLORD_ENDPOINT.
 *
 * `idempotencyKey` is the transmission id: a process run again after a crash
 * sends the same transmission, and every landlord we speak to replaces the
 * days it carries whole, so a repeat changes nothing the landlord holds.
 */

/** The protocols an adapter speaks: one per landlord system. */
export const LANDLORD_PROTOCOLS = ['tangent'] as const;
type LandlordProtocol = (typeof LANDLORD_PROTOCOLS)[number];

export interface Transmission {
  readonly protocol: LandlordProtocol;
  /** The landlord's code for the premises or terminal: it picks the login, one per machine id. */
  readonly machineId: string;
  readonly contentType: string;
  /** The exact bytes the feature rendered and hashed. */
  readonly body: string;
  /** The transmission id. */
  readonly idempotencyKey: string;
}

/** Why nothing reached the landlord, or nothing came back from it. */
export const NOT_TRANSMITTED = ['unreachable', 'timed out', 'login refused', 'not configured', 'sandbox'] as const;
type NotTransmitted = (typeof NOT_TRANSMITTED)[number];

/**
 * The landlord's answer, in its own words: `accepted` with the counts it
 * reported (rows received and rows it stored), `rejected` with its code and
 * message, or `not transmitted` when it never answered.
 */
export type TransmissionAnswer =
  | { readonly status: 'accepted'; readonly message: string; readonly received: number; readonly stored: number }
  | { readonly status: 'rejected'; readonly code: string | null; readonly message: string }
  | { readonly status: 'not transmitted'; readonly why: NotTransmitted };

export interface LandlordEndpointAdapter {
  transmit(transmission: Transmission): Promise<TransmissionAnswer>;
}

/** Every answer the emulator plays and the contract (tests/contract.ts) holds each adapter to. */
export const LANDLORD_ENDPOINT_SCENARIOS = ['accepted', 'rejected', 'timed-out', 'unreachable', 'login-refused', 'double-accepted', 'not-configured'] as const;
export const landlordEndpoint = defineSeam<LandlordEndpointAdapter>()('landlord endpoint', LANDLORD_ENDPOINT_SCENARIOS);
export type LandlordEndpointSeam = typeof landlordEndpoint;
