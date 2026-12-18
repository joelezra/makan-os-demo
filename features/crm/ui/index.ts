import { bindPages, canIssue, canList, marketFormat, type ProjectionName, type ShowQuery } from '@makan/command-center/kit';
import type { CampaignRow, feature } from '../domain/index.ts';
import { routes } from '../domain/values.ts';
import { t } from './strings.ts';
import { t as membership } from './membership.strings.ts';
import { crm } from './reads.ts';
import { t as given } from './given-vouchers.strings.ts';

/**
 * crm's ui surface entry, read by the command center's generated
 * features.gen.ts: a lazy page per route of crm's values entry, so the
 * public join page never downloads the staff page. A route without a page,
 * or a page without a route, does not compile. Its staff pages sit in the
 * sidebar after Home; the campaigns only for staff who may list them, the
 * sign-up settings only for staff who may change them (the owner). The
 * counter (redeem) is a restaurant screen the kiosk will take over: reached
 * by its address, not the CRM menu.
 */
/** The menu's figures are written in the default market's way: the frame draws before a page reads its group's market. */
const format = marketFormat();
const count = (value: number | undefined) => (value === undefined ? null : format.count(value));
const notErased = (row: { total: number; erased?: number } | undefined) => count(row === undefined ? undefined : row.total - (row.erased ?? 0));

/** A projection's rows for a sidebar count: any other answer counts nothing, and the page itself says why. */
async function listed<P extends ProjectionName<typeof feature>>(groupId: string, projection: P, query: ShowQuery = { limit: 500 }) {
  const answer = await crm.show(groupId, projection, query);
  return answer.outcome === 'rows' ? answer.rows : [];
}

/** Open campaigns, as "3 live": not ended by hand and not past their last day (today in the default market). */
function live(campaigns: readonly CampaignRow[]): string {
  const today = format.today();
  return t.campaigns.live(campaigns.filter((row) => row.endedAt === null && row.campaign.entry.from <= today && (row.campaign.entry.until === null || row.campaign.entry.until >= today)).length, format.count);
}

export const ui = bindPages(
  routes,
  {
    join: () => import('./join.tsx'),
    membership: () => import('./membership.tsx'),
    members: () => import('./members.tsx'),
    member: () => import('./member.tsx'),
    privacy: () => import('./privacy.tsx'),
    cashbackTerms: () => import('./cashback-terms.tsx'),
    redeem: () => import('./redeem.tsx'),
    campaigns: () => import('./campaigns.tsx'),
    vouchers: () => import('./catalogue.tsx'),
    givenVouchers: () => import('./given-vouchers.tsx'),
    voucherStation: () => import('./voucher-station.tsx'),
    signUpSettings: () => import('./sign-up-settings.tsx'),
  },
  {
    nav: {
      members: { label: t.members.title, icon: 'people', app: 'guests', rank: 10, count: async (groupId) => notErased((await listed(groupId, 'member-count', {}))[0]) },
      membership: { label: membership.title, icon: 'tiers', app: 'guests', rank: 20, shows: (staff) => canList(staff, 'crm', 'programme-revisions') },
      campaigns: { label: t.campaigns.title, icon: 'megaphone', app: 'guests', rank: 30, shows: (staff) => canList(staff, 'crm', 'campaigns'), count: async (groupId) => live(await listed(groupId, 'campaigns')) },
      vouchers: { label: t.catalogue.title, icon: 'ticket', app: 'guests', rank: 40, shows: (staff) => canList(staff, 'crm', 'campaigns'), count: async (groupId) => count((await listed(groupId, 'offers')).filter((offer) => offer.archivedAt === null).length) },
      givenVouchers: { label: given.title, icon: 'ticket', app: 'guests', rank: 45, shows: (staff) => canList(staff, 'crm', 'voucher-history') },
      signUpSettings: { label: t.signUpSettings.title, icon: 'id-card', app: 'guests', rank: 58, shows: (staff) => canIssue(staff, 'crm', 'change-crm-settings') },
    },
  },
);
