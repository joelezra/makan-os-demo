import type { AnyFeature, InputOf } from '@makan/contracts';
import { cliName } from '@makan/contracts/client';
import { Unanswered, command, type WireOutcome } from '../api.ts';
import type { Issued } from '../issuer.ts';

export { Unanswered, newCommandId, publicMediaUrl, reader, rowsOf, seamsOff, type NoAnswer, type ProjectionName, type Reader, type Shown, type ShownRow, type ShowQuery, type WireOutcome } from '../api.ts';
export { marketFormat, type MarketFormat } from '../market.ts';
export type { Issued, IssueRefusal } from '../issuer.ts';

type CommandName<F extends AnyFeature> = keyof F['commands'] & string;
type CommandInput<F extends AnyFeature, K extends CommandName<F>> = InputOf<F['commands'][K]['command']>;

/**
 * A bearer code the caller holds (a diner key, a scanned card): sent in the
 * body field the feature's manifest names for it (`bearerCodes.resolve`,
 * kit/bearer-code.ts `from`), which the cloud swaps for what the code names
 * before the body is parsed, so no decider, event or log sees it.
 */
export interface BearerCode {
  readonly field: string;
  readonly code: string;
}

export interface SiteIssueOptions {
  readonly bearer?: BearerCode;
}

export interface SiteIssuer<F extends AnyFeature> {
  /** The feature it issues to, as its manifest names it. */
  readonly feature: F['name'];
  /** POST /api/g/:groupId/:feature/:command as the public page (a `customer` actor), under `commandId`, retried until answered. */
  issue<K extends CommandName<F>>(groupId: string, command: K, body: CommandInput<F, K>, commandId: string, options?: SiteIssueOptions): Promise<Issued<F, K>>;
}

/**
 * How a page of the ordering site sends a command: the staff kit's
 * `issuer` without its reads cache (react-query) and its staff checks, so
 * the site's bundle holds neither. Typed by the manifest the same way
 * (`siteIssuer<typeof feature>('<feature>')`, the manifest by `import
 * type`). A command a bearer code names its caller by takes the code in
 * `options.bearer`. Unanswered within the kit's retry window, it resolves
 * the kit's Unanswered, never throws it.
 */
export function siteIssuer<F extends AnyFeature>(feature: F['name']): SiteIssuer<F> {
  return {
    feature,
    issue: async <K extends CommandName<F>>(groupId: string, name: K, body: CommandInput<F, K>, commandId: string, options: SiteIssueOptions = {}): Promise<Issued<F, K>> => {
      const sent: unknown = options.bearer === undefined ? body : { ...(body as object), [options.bearer.field]: options.bearer.code };
      let answer: WireOutcome;
      try {
        answer = await command(groupId, feature, cliName(name), sent, commandId);
      } catch (error) {
        if (error instanceof Unanswered) return error;
        throw error;
      }
      return answer as Issued<F, K>;
    },
  };
}
