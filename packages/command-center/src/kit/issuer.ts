import type { QueryFilters } from '@tanstack/react-query';
import type { AnyFeature, InputOf, RuntimeRefusal } from '@makan/contracts';
import { cliName } from '@makan/contracts/client';
import { Unanswered, canIssue, command, type CallerAs, type ProjectionName, type SignedIn, type WireOutcome } from './api.ts';
import { projectionKey, shownClient, signedOut } from './shown.ts';

type CommandName<F extends AnyFeature> = keyof F['commands'] & string;
type CommandInput<F extends AnyFeature, K extends CommandName<F>> = InputOf<F['commands'][K]['command']>;
type RefusalOf<F extends AnyFeature, K extends CommandName<F>> = F['commands'][K]['refuses'][number];

/** Why an issue of command K was refused: one of its declared refusals, or one the runtime sends for any command (`RuntimeRefusal`, said by the kit's `sayRefusal`). */
export type IssueRefusal<F extends AnyFeature, K extends CommandName<F>> = RefusalOf<F, K> | RuntimeRefusal;

/** An issue's answer: the cloud's, its refusal an `IssueRefusal`, or Unanswered. */
export type Issued<F extends AnyFeature, K extends CommandName<F>> =
  | Exclude<WireOutcome, { readonly outcome: 'refused' | 'rows' }>
  | (Omit<Extract<WireOutcome, { readonly outcome: 'refused' }>, 'refusal'> & { readonly refusal: IssueRefusal<F, K> })
  | Unanswered;

export interface IssueOptions<F extends AnyFeature> {
  /** Who issues it when it is not the page's session: a member's pass, a crew pass, a bound station, or a supplier contact's pass. */
  readonly as?: CallerAs;
  /** The feature's projections an accepted issue changes: every mounted read of them in the group is read again. */
  readonly rereads?: readonly ProjectionName<F>[];
}

export interface Issuer<F extends AnyFeature> {
  /** The feature it issues to, as its manifest names it. */
  readonly feature: F['name'];
  /** POST /api/g/:groupId/:feature/:command under `commandId`; accepted, it starts the rereads. */
  issue<K extends CommandName<F>>(groupId: string, command: K, body: CommandInput<F, K>, commandId: string, options?: IssueOptions<F>): Promise<Issued<F, K>>;
  /** Whether the signed-in staff may issue this command: a page hides what it may not. */
  canIssue(staff: SignedIn | null, command: CommandName<F>): boolean;
}

/**
 * How a page sends a command: `issuer<typeof feature>('<feature>')`, the
 * manifest imported with `import type` (R21), typed by it like the reader.
 * Only a declared command compiles, its body is its schema's input, and a
 * refusal is one the command declares or one the runtime sends for any
 * command (`RuntimeRefusal`), so a slip fails tsc, not the page (consent.tsx
 * compared a refusal string with any literal).
 *
 * `issue` sends under the tap's command id (held by the page until an
 * answer, `newCommandId`), retried until answered (RETRY_FOR_MS). Accepted,
 * it starts a read again of every mounted read of the projections `rereads`
 * names in the group (shown.ts), and settles on the command's answer without
 * waiting for them: each read says its own state. Anything else rereads
 * nothing. Unanswered within RETRY_FOR_MS, it resolves the kit's
 * Unanswered (never throws it), which the page says with `sayNoAnswer`.
 */
export function issuer<F extends AnyFeature>(feature: F['name']): Issuer<F> {
  return {
    feature,
    canIssue: (staff, name) => canIssue(staff, feature, cliName(name)),
    issue: async <K extends CommandName<F>>(groupId: string, name: K, body: CommandInput<F, K>, commandId: string, options: IssueOptions<F> = {}): Promise<Issued<F, K>> => {
      let answer: WireOutcome;
      try {
        answer = await command(groupId, feature, cliName(name), body, commandId, options.as);
      } catch (error) {
        if (error instanceof Unanswered) return error;
        throw error;
      }
      if (answer.outcome === 'accepted')
        for (const projection of options.rereads ?? []) {
          const filters: QueryFilters = { queryKey: projectionKey(feature, groupId, projection), predicate: (query) => !signedOut(query) };
          void shownClient.cancelQueries(filters).then(() => shownClient.invalidateQueries(filters));
        }
      return answer as Issued<F, K>;
    },
  };
}
