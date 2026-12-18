import { publicLink } from '@makan/command-center/kit';
import { UTM_MEDIUMS, UTM_VALUE_PATTERN, routes } from '../domain/values.ts';

export type UtmMedium = (typeof UTM_MEDIUMS)[number];
export interface Utm {
  readonly source: string;
  readonly medium: UtmMedium;
  readonly campaign: string;
}

/** A value as a utm value may be: lowercase letters, digits, dashes and underscores, at most 60. */
const slugOf = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|-+$/g, '')
    .slice(0, 60);

/**
 * The utm parameters of a link or QR the command center makes for customers:
 * where it sits (`source`, the source tag), how it is reached (`medium`) and
 * the campaign it is for (its source tag, the campaign's slug). Added beside
 * the `?s=` source tag, which stays the domain's own.
 */
export function utmQuery(source: string, medium: UtmMedium, campaign: string = source): Record<string, string> {
  return { utm_source: slugOf(source) || 'direct', utm_medium: medium, utm_campaign: slugOf(campaign) || 'direct' };
}

/** The utm triple a page was opened with, when all three are there and valid; anything else from the URL is dropped. */
export function utmOf(query: URLSearchParams): Utm | null {
  const source = query.get('utm_source');
  const medium = query.get('utm_medium');
  const campaign = query.get('utm_campaign');
  if (source === null || campaign === null || !UTM_VALUE_PATTERN.test(source) || !UTM_VALUE_PATTERN.test(campaign)) return null;
  const known = UTM_MEDIUMS.find((each) => each === medium);
  return known === undefined ? null : { source, medium: known, campaign };
}

/**
 * A member's invite link is short, the join page and `?r=<code>` alone, so it
 * reads well in a chat. The join page reads a bare `r` as this source tag and
 * utm triple: what the long link (`?s=invite&r=...&utm_...`) spelled out, which
 * links already shared still carry.
 */
export const INVITE_SOURCE = 'invite';
export const INVITE_UTM: Utm = { source: INVITE_SOURCE, medium: 'link', campaign: INVITE_SOURCE };

/** The same triple as link parameters, to carry it on to another page. */
export const utmParams = (utm: Utm): Record<string, string> => ({ utm_source: utm.source, utm_medium: utm.medium, utm_campaign: utm.campaign });

/**
 * The join page's address for a source tag (and the rest of `query`), in two
 * forms: `link` to copy and send, `qr` to scan. Each says how it was reached.
 */
export function joinLinks(groupId: string, host: string | null | undefined, query: Readonly<Record<string, string>>, source: string, campaign: string = source): { readonly link: string; readonly qr: string } {
  const at = (medium: UtmMedium) => publicLink(routes.join, { groupId }, { ...query, ...utmQuery(source, medium, campaign) }, host);
  return { link: at('link'), qr: at('qr') };
}
