import type { GroupId } from '../ids.ts';
import type { AnyCommandKind, CommandOf } from './command.ts';
import type { ProjectionsReader } from './process.ts';
import type { AdapterOf, AnySeam } from './seam.ts';

/**
 * A webhook: what a seam's outside party posts to the cloud on its own
 * (a payment rail saying a payment was held), heard by the feature that
 * follows that party. The cloud's inbound route, POST
 * /webhooks/<seam>/<adapter>, reads the raw body under its cap, hands it with
 * its headers to `hear`, and issues the commands of a `heard` answer as the
 * system actor named by the webhook, each through the runtime's normal path
 * (who may issue it, the group's edition, the decider). The cloud derives each
 * command's id from the webhook, the command's kind and its `key`, so a
 * repeated delivery replays and records nothing new.
 *
 * `hear` does the adapter's own check of the delivery (its signature) first
 * and reads only the projections it needs to find the group; it writes
 * nothing. One webhook per seam: the route finds it by the seam alone.
 */
export interface Webhook<Name extends string, S extends AnySeam, C extends AnyCommandKind> {
  /** The system actor's process its commands are issued as (`system:<name>`). */
  readonly name: Name;
  readonly intent: string;
  readonly seam: S;
  /** Commands it may issue, each the feature's own and allowing the system actor. */
  readonly issues: readonly C[];
  hear(request: WebhookRequest, deps: WebhookDeps<S>): Promise<WebhookAnswer<C>>;
}

/** A delivery as the cloud received it: the raw body, unparsed, because a signature is over its bytes. */
export interface WebhookRequest {
  readonly headers: { get(name: string): string | null };
  readonly rawBody: string;
}

/** What `hear` reads: the adapter the cloud runs for the seam, and projection rows. Never a write. */
export interface WebhookDeps<S extends AnySeam> {
  readonly adapter: AdapterOf<S>;
  readonly projections: ProjectionsReader;
}

/** A command a heard webhook issues, with the key that names what was heard (the outside party's reference and its answer): the command id is derived from it. */
export type WebhookIssue<C extends AnyCommandKind> = C extends AnyCommandKind ? CommandOf<C> & { readonly key: string } : never;

/**
 * What a delivery was.
 *
 *  refused        not the party's (its signature does not hold): the route answers 401 and writes nothing
 *  nothing to do  the party's, but about nothing the feature follows, or about a reference no group holds: 200, logged with `why`
 *  heard          the commands to issue in `groupId`: 200 whatever the deciders answer, a refusal logged
 */
export type WebhookAnswer<C extends AnyCommandKind> =
  | { readonly heard: 'refused' }
  | { readonly heard: 'nothing to do'; readonly why: string }
  | { readonly heard: 'heard'; readonly groupId: GroupId; readonly commands: readonly WebhookIssue<C>[] };

export function defineWebhook<Name extends string, S extends AnySeam, C extends AnyCommandKind>(spec: {
  name: Name;
  intent: string;
  seam: S;
  issues: readonly C[];
  hear(request: WebhookRequest, deps: WebhookDeps<S>): Promise<WebhookAnswer<C>>;
}): Webhook<Name, S, C> {
  return Object.freeze({ ...spec });
}

export type AnyWebhook = Webhook<string, AnySeam, AnyCommandKind>;
