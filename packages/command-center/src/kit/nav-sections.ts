import { strings } from './strings.ts';

/**
 * The menu's sections: the back office is one app with one sign-in, and its
 * pages fall into the apps a restaurant knows them by (the counter's POS, the
 * kitchen's KDS, the warehouse, its people, its guests, its money, its
 * setup). Home stays above them all. The features declare their entries and
 * know nothing of sections; the shell sorts them here, by the entry's path,
 * else by its feature, else into Setup, so a new page is never left out of
 * the menu. Within a section the pages keep the order below, and a page not
 * listed follows them in its rank.
 */
export type SectionId = 'front-of-house' | 'kitchen' | 'warehouse' | 'people' | 'guests' | 'finance' | 'setup';

export interface Section {
  readonly id: SectionId;
  readonly label: string;
  /** Its pages by path, in the order the section shows them. */
  readonly paths: readonly string[];
  /** A page of one of these features whose path is not listed in any section joins this one. */
  readonly features: readonly string[];
  /** Open when the menu first draws, whatever page is shown (the current page's section always is). */
  readonly openAtFirst?: boolean;
}

const s = strings.shell.sections;

export const SECTIONS: readonly Section[] = [
  {
    id: 'front-of-house',
    label: s.frontOfHouse,
    paths: ['/kiosk/buzzers-and-clips', '/menu', '/menu/items', '/menu/sold-out', '/ordering-site/orders', '/ordering-site/settings', '/payments/alerts', '/payments/settings', '/orders/settings', '/payments/refunds', '/payments/refund-reasons'],
    features: ['token-pool', 'menu-catalogue', 'menu-item-list', 'bill-and-receipt', 'ordering-site'],
  },
  { id: 'kitchen', label: s.kitchen, paths: ['/kitchen'], features: ['kitchen-display'] },
  {
    id: 'warehouse',
    label: s.warehouse,
    paths: ['/stock/on-hand', '/stock/items', '/stock/suppliers', '/purchasing/orders', '/purchasing/contacts', '/purchasing/messages', '/stock/counts', '/stock/waste', '/stock/waste/sign-off', '/stock/locations', '/stock/recipes', '/purchasing/settings'],
    features: ['wms', 'procurement'],
    openAtFirst: true,
  },
  {
    id: 'people',
    label: s.people,
    paths: ['/staff', '/crew/members', '/roster', '/roster/attendance', '/roster/requests', '/roster/settings', '/incentives/rules', '/incentives/months'],
    features: ['staff', 'crew', 'roster', 'incentives'],
  },
  {
    id: 'guests',
    label: s.guests,
    paths: ['/crm/members', '/crm/membership', '/crm/campaigns', '/crm/vouchers', '/crm/given-vouchers', '/incentives/reviews', '/crm/sign-up-settings', '/bowl-weight-game/settings', '/bowl-weight-game/results'],
    features: ['crm', 'bowl-weight-game'],
  },
  { id: 'finance', label: s.finance, paths: ['/stock/value', '/stock/months', '/stock/accounts', '/stock/sales-in'], features: [] },
  { id: 'setup', label: s.setup, paths: ['/stations', '/pictures', '/legal-entities', '/feedback'], features: ['organisation', 'feedback'] },
];

/** What the menu knows of an entry to place it: a built page's path and feature, or a page not built yet (no path), placed by its icon. */
export interface Placed {
  readonly path?: string;
  readonly feature?: string;
  readonly icon: string;
}

/** The modules not built yet, by their icon: Reports reads the money. */
const SOON_IN: Readonly<Record<string, SectionId>> = { chart: 'finance' };

/** Where an entry sits: `top` for Home, above every section. */
export function sectionOf(entry: Placed): SectionId | 'top' {
  if (entry.icon === 'home') return 'top';
  if (entry.path === undefined) return SOON_IN[entry.icon] ?? 'setup';
  const path = entry.path.toLowerCase();
  const byPath = SECTIONS.find((section) => section.paths.includes(path));
  if (byPath !== undefined) return byPath.id;
  const byFeature = entry.feature === undefined ? undefined : SECTIONS.find((section) => section.features.includes(entry.feature ?? ''));
  return byFeature?.id ?? 'setup';
}

export interface Grouped<T> {
  readonly top: readonly T[];
  /** Every section that holds an entry, in the menu's order; an empty one is left out. */
  readonly sections: readonly { readonly section: Section; readonly items: readonly T[] }[];
}

/** The entries (already in rank order) by section; within one, its listed paths first in their order, then the rest as they came. */
export function grouped<T>(items: readonly T[], placed: (item: T) => Placed): Grouped<T> {
  const top: T[] = [];
  const by = new Map<SectionId, { item: T; at: number; came: number }[]>();
  items.forEach((item, came) => {
    const where = placed(item);
    const id = sectionOf(where);
    if (id === 'top') {
      top.push(item);
      return;
    }
    const section = SECTIONS.find((candidate) => candidate.id === id);
    const at = where.path === undefined ? -1 : (section?.paths.indexOf(where.path.toLowerCase()) ?? -1);
    const list = by.get(id) ?? [];
    list.push({ item, at: at === -1 ? Number.POSITIVE_INFINITY : at, came });
    by.set(id, list);
  });
  return {
    top,
    sections: SECTIONS.flatMap((section) => {
      const list = by.get(section.id);
      if (list === undefined) return [];
      return [{ section, items: [...list].sort((a, b) => a.at - b.at || a.came - b.came).map(({ item }) => item) }];
    }),
  };
}
