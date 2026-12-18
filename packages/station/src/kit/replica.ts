import type { ZodType } from 'zod';
import { StoredEventWire, type BusinessDay, type StoredEvent } from '@makan/contracts';

/** An event kind as its declaration gives it: the payload is parsed by its schema, so a held event is one the kind accepts. */
export interface HeldKind {
  readonly kind: string;
  readonly kindVersion: number;
  readonly payload: ZodType;
}

/** A cloud event as a feature names it for a station's replica: its declaration, payload, and the outlet and day of an outlet-scoped kind. */
export interface HeldEventSpec {
  readonly event: HeldKind;
  readonly payload: unknown;
  readonly outlet?: { readonly outletId: string; readonly businessDay: BusinessDay };
}

const SAMPLE_STAFF = '0192a1b2-0000-7000-8000-0000000ca5e2';

/** A 12-digit hex tail for the n-th sample id. */
const tail = (n: number) => n.toString(16).padStart(12, '0');

/**
 * Cloud events a station holds before station sync, as the cloud would have
 * stored them in the group's stream (sample data and the demo panel's
 * settings: never a live outlet's). `series` keeps two features' ids apart;
 * each event gets the next sequence from `from`.
 */
export function heldEvents(groupId: string, at: string, series: number, specs: readonly HeldEventSpec[], from = 1): readonly StoredEvent[] {
  return specs.map((spec, index) => {
    const n = series * 0x1000000 + from + index;
    const event = StoredEventWire.parse({
      eventId: `0192a1b2-0000-7000-8000-${tail(n)}`,
      streamId: groupId,
      sequence: from + index,
      kind: spec.event.kind,
      kindVersion: spec.event.kindVersion,
      commandId: `0192a1b2-0000-7000-9000-${tail(n)}`,
      groupId,
      ...(spec.outlet !== undefined && { outletId: spec.outlet.outletId, businessDay: spec.outlet.businessDay }),
      actor: { kind: 'staff', staffId: SAMPLE_STAFF, role: 'owner' },
      eventTime: at,
      recordedTime: at,
      payload: spec.event.payload.parse(spec.payload),
    });
    // The wire schema is the stored event's boundary shape; behind it the typed envelope.
    return event as unknown as StoredEvent;
  });
}
