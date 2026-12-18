import { randomBytes, randomInt } from 'node:crypto';
import { uuidV7 } from '@makan/contracts';

/**
 * Values no other test of the run holds: a name a person reads (`fresh`) and
 * an id a command carries (`freshId`). A spec draws these, never its own
 * random (R-032): six random hex digits, the specs' habit, give about 48
 * pairs alike among 40,000 names (40,000² / 2 / 16⁶).
 */

/** The base the tag is written in: digits and lowercase letters, so a tag fits a name, a slug and an id alike. */
const BASE = 36;
/** Width of the worker's field: two base-36 digits hold 1,296 workers, which no run reaches. */
const WORKER_WIDTH = 2;
const WORKERS = BASE ** WORKER_WIDTH;
/** Width of the count: four base-36 digits, 1,679,616 draws per worker. Fixed, so every tag is as long as every other and no fresh name sits inside a later one ("abc001" in "abc0010"), which a spec's `hasText` would match. */
const COUNT_WIDTH = 4;
const DRAWS = BASE ** COUNT_WIDTH;

/**
 * TEST_WORKER_INDEX, unique to each worker process of a Playwright run, a
 * retry's new worker too (0 outside Playwright).
 */
const worker = Number(process.env['TEST_WORKER_INDEX'] ?? 0);
/** Three random base-36 digits of this process: two runs against one kept server (`pnpm dev`) draw apart. */
const stamp = randomInt(0, BASE ** 3)
  .toString(BASE)
  .padStart(3, '0');
let drawn = 0;

/**
 * `name` and a tag no other draw of the run gives, after a space ("Card hold
 * k3x020001"), or straight after a name that ends in a mark ("kiosk-k3x020001"):
 * the run stamp, this worker's index in two digits, then this worker's count
 * of draws in four, so workers never meet, every tag has the same nine
 * characters, and a run started again against the same server meets the last
 * one only when the stamps come out alike.
 */
export function fresh(name: string): string {
  if (!Number.isInteger(worker) || worker < 0 || worker >= WORKERS) throw new Error(`fresh: TEST_WORKER_INDEX is ${String(process.env['TEST_WORKER_INDEX'])}, outside 0 to ${String(WORKERS - 1)}`);
  if (drawn === DRAWS) throw new Error(`fresh: this worker drew all ${String(DRAWS)} tags of its count`);
  const tag = `${stamp}${worker.toString(BASE).padStart(WORKER_WIDTH, '0')}${drawn.toString(BASE).padStart(COUNT_WIDTH, '0')}`;
  drawn += 1;
  return /[\p{L}\p{N}]$/u.test(name) ? `${name} ${tag}` : `${name}${tag}`;
}

/** A UUIDv7 made now: an id for a command, an event or a draft, as a shell mints one (@makan/contracts uuidV7). */
export function freshId(): string {
  return uuidV7(randomBytes(16), Date.now());
}
