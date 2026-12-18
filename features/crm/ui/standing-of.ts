import { standingOf, type HeldStanding, type ProgrammeShown, type Standing } from '../domain/values.ts';
import type { CrmRow } from './reads.ts';

/** The programme as the pages show it, from the two public rows: the one in force, and the tiers a group had before its first publish. */
export function programmeShown(programme: CrmRow<'programme'> | undefined, former: CrmRow<'former-tiers'> | undefined): ProgrammeShown {
  return { live: programme?.live ?? null, ladders: programme?.ladders ?? [], former: former?.tiers ?? [] };
}

/** Of the programme a page holds and one it just read, the later revision: answers can come out of order. Two reads of one revision keep the one held; before the first publish there is none to keep. */
export function laterProgramme(held: ProgrammeShown, read: ProgrammeShown): ProgrammeShown {
  return held.live === null || (read.live?.revision ?? 0) > held.live.revision ? read : held;
}

/** A member's standing as a page reads it: programme.values.ts standingOf, over the instants as the wire carries them. */
export function standingNow(programme: ProgrammeShown, held: HeldStanding & { readonly cashbackSen: number }): Standing {
  return standingOf(programme, held, (a, b) => Date.parse(a) < Date.parse(b));
}
