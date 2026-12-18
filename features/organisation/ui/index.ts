import { bindPages, canIssue, canList, reader, rowsOf, strings, type Face, type StaffPlaceLine } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { ORGANISATION, routes } from '../domain/values.ts';
import { t } from './strings.ts';

const organisation = reader<typeof feature>(ORGANISATION.feature);

/** The group's name and logos from its group-name row, for the frame's head on every staff page; null until the group is named, and a throw on any answer but rows, so the frame reads it again. */
async function groupFace(groupId: string): Promise<Face | null> {
  const [row] = rowsOf(await organisation.show(groupId, ORGANISATION.groupName));
  return row === undefined ? null : { name: row.name, ...(row.logoUrl !== undefined && { logoUrl: row.logoUrl }), ...(row.squareLogoUrl !== undefined && { squareLogoUrl: row.squareLogoUrl }) };
}

const OUTLETS_PAGE = 500;

async function outletPlaces(groupId: string): Promise<readonly StaffPlaceLine[]> {
  const lines: StaffPlaceLine[] = [];
  for (;;) {
    const page = rowsOf(await organisation.show(groupId, ORGANISATION.outlets, { limit: OUTLETS_PAGE, after: lines.at(-1)?.placeId }));
    lines.push(...page.map((outlet) => ({ role: 'outlet-manager' as const, placeId: outlet.outletId, placeName: outlet.name })));
    if (page.length < OUTLETS_PAGE) return lines;
  }
}

/** The ui surface entry, read by the command center's generated features.gen.ts: the staff home, first in the sidebar for all staff, the owner's Pictures and Legal entities pages, in the sidebar for owners, the Stations page for whoever may set a station, the group's face the frame draws, and the outlets the Staff page offers an outlet manager. */
export const ui = bindPages(
  routes,
  {
    home: () => import('./home.tsx'),
    pictures: () => import('./pictures.tsx'),
    legalEntities: () => import('./legal-entities.tsx'),
    stations: () => import('./stations.tsx'),
  },
  {
    nav: {
      home: { label: strings.shell.home, icon: 'home', rank: 0 },
      pictures: { label: t.pictures.title, icon: 'pictures', app: 'setup', rank: 85, shows: (staff) => staff.role === 'owner' },
      legalEntities: { label: t.legalEntities.title, icon: 'building', app: 'setup', rank: 86, shows: (staff) => staff.role === 'owner' },
      stations: { label: t.stations.title, icon: 'scan', app: 'setup', rank: 84, shows: (staff) => canIssue(staff, ORGANISATION.feature, ORGANISATION.setStation) },
    },
    groupFace,
    sections: {
      'staff places': { feature: ORGANISATION.feature, label: t.staffOutlets, rank: 10, shows: (staff) => canList(staff, ORGANISATION.feature, ORGANISATION.outlets), lines: ({ groupId }) => outletPlaces(groupId) },
    },
  },
);
