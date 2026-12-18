import { expect } from 'vitest';
import { decisionMatchers, type ExpectedEvent } from './testing.ts';
import type { Detail } from './kit/decider.ts';
import type { AnyRecordKind } from './kit/record.ts';

/**
 * `import '@makan/contracts/testing/vitest'` in a test file registers the
 * decision matchers with vitest. Kept apart from testing.ts so that file stays
 * free of any runner (the CLI checks use it too).
 */
expect.extend(decisionMatchers);

declare module 'vitest' {
  // vitest's extension point for custom matchers; a merged declaration must repeat its type parameters.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- T is vitest's, unused here
  interface Matchers<R extends void | Promise<void> = void | Promise<void>, T = unknown> {
    /** Accepted, with exactly these events (kind and payload) in this order. */
    toAccept(events: readonly ExpectedEvent[]): R;
    /** Refused with this refusal, and this detail when given. */
    toRefuse(refusal: string, detail?: Detail): R;
    /** Accepted with a write to this record id that sets at least these fields. */
    toWriteRecord(record: AnyRecordKind, id: string, set: object): R;
    /** Accepted with an erasure of this record, by `{ id }` or by `{ identity }`. */
    toEraseRecord(record: AnyRecordKind, target: object): R;
  }
}
