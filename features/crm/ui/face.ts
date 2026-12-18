import { useEffect, useState } from 'react';
import { marketOf, type MarketFacts } from '@makan/contracts/client';
import { marketFormat, type Face, type MarketFormat } from '@makan/command-center/kit';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { t, type Registration } from './strings.ts';
import { organisation } from './reads.ts';

/**
 * Whose page a customer is on, and the market it is in. The brands, the
 * group's name and its market are the organisation's public rows, read by
 * anyone. A page carries the brand of the link the person opened (`?brand=`),
 * else the brand most of their vouchers are for, else the group.
 */
export interface Faces {
  readonly group: Face | null;
  readonly brands: ReadonlyMap<string, Face>;
  /**
   * The group's market (marketOf: Malaysia when it set none, or when the row
   * could not be read): what a phone typed without a country code is read in.
   * A brand has no market of its own; an outlet may (organisation `set
   * outlet`), but no public page is at an outlet.
   */
  readonly market: MarketFacts;
  /** The company behind the group, which the privacy notice names as the data controller; null until the group gives it (`name group`). */
  readonly registration: Registration | null;
}

type FaceRow = { readonly name: string; readonly mark?: string | undefined; readonly logoUrl?: string | undefined; readonly squareLogoUrl?: string | undefined; readonly headerPhotoUrl?: string | undefined };
const faceOf = ({ name, mark, logoUrl, squareLogoUrl, headerPhotoUrl }: FaceRow): Face => ({ name, ...(mark !== undefined && { mark }), ...(logoUrl !== undefined && { logoUrl }), ...(squareLogoUrl !== undefined && { squareLogoUrl }), ...(headerPhotoUrl !== undefined && { headerPhotoUrl }) });

/**
 * How long a group's faces, once read, serve the next page that asks: the
 * join page and the member page it lands on read them once between them.
 * Short, so a brand renamed on a staff page shows on the next page soon.
 */
const FACES_FRESH_MS = 5 * 60_000;

const read = new Map<string, { readonly at: number; readonly faces: Faces }>();

function fresh(groupId: string): Faces | null {
  const held = read.get(groupId);
  return held !== undefined && performance.now() - held.at < FACES_FRESH_MS ? held.faces : null;
}

async function readFaces(groupId: string): Promise<Faces> {
  const [group, brands, market] = await Promise.all([organisation.show(groupId, ORGANISATION.groupName), organisation.show(groupId, ORGANISATION.brands, { limit: 500 }), organisation.show(groupId, ORGANISATION.market)]);
  const named = group.outcome === 'rows' ? group.rows[0] : undefined;
  const rows = brands.outcome === 'rows' ? brands.rows : [];
  const set = market.outcome === 'rows' ? market.rows[0] : undefined;
  const faces: Faces = { group: named === undefined ? null : faceOf(named), brands: new Map(rows.map((row) => [row.brandId, faceOf(row)])), market: marketOf(set?.market), registration: named?.registration ?? null };
  // Only a full answer is kept: a row that could not be read is asked for again by the next page.
  if (group.outcome === 'rows' && brands.outcome === 'rows' && market.outcome === 'rows') read.set(groupId, { at: performance.now(), faces });
  return faces;
}

/** The group's and its brands' faces, once read (as anyone: no pass, no session needed); null until then. A page opened within FACES_FRESH_MS of the last read has them at once. */
export function useFaces(groupId: string): Faces | null {
  const [faces, setFaces] = useState<Faces | null>(() => fresh(groupId));
  useEffect(() => {
    const held = fresh(groupId);
    if (held !== null) {
      setFaces(held);
      return;
    }
    let live = true;
    readFaces(groupId).then(
      (answer) => {
        if (live) setFaces(answer);
      },
      () => {
        if (live) setFaces({ group: null, brands: new Map(), market: marketOf(undefined), registration: null });
      },
    );
    return () => {
      live = false;
    };
  }, [groupId]);
  return faces;
}

/** The brand most of these vouchers are for, if any is. */
export function brandOfMost(vouchers: readonly { readonly terms: { readonly brands?: readonly { readonly brandId: string }[] | undefined } }[]): string | null {
  const counts = new Map<string, number>();
  for (const voucher of vouchers) for (const { brandId } of voucher.terms.brands ?? []) counts.set(brandId, (counts.get(brandId) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** The face of a page: the link's brand, else the given fallback brand, else the group. */
export function faceFor(faces: Faces | null, ...brandIds: readonly (string | null)[]): Face | null {
  if (faces === null) return null;
  for (const brandId of brandIds) {
    const brand = brandId === null ? undefined : faces.brands.get(brandId);
    if (brand !== undefined) return brand;
  }
  return faces.group;
}

/** The market of a page, once its faces are read; Malaysia until then (a staff page does not wait for it). */
export const marketOfFaces = (faces: Faces | null): MarketFacts => faces?.market ?? marketOf(undefined);

/** How a page writes money, counts, dates and times: in its faces' market, Malaysia's until they are read. */
export const formatOf = (faces: Faces | null): MarketFormat => marketFormat(marketOfFaces(faces));

/** Who keeps a member's data: the group, by its name. */
export const controllerOf = (faces: Faces | null) => faces?.group?.name ?? t.join.controllerUnknown;

/** The one brand all of a campaign's offers are for, if they share one: what its links carry as `?brand=`. */
export function brandOfOffers(offers: readonly { readonly terms: { readonly brands?: readonly { readonly brandId: string }[] | undefined } }[]): string | null {
  const ids = new Set(offers.flatMap((offer) => (offer.terms.brands ?? []).map((brand) => brand.brandId)));
  const [only] = ids;
  return ids.size === 1 && offers.every((offer) => (offer.terms.brands?.length ?? 0) > 0) && only !== undefined ? only : null;
}
