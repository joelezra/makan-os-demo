import { BrandId, LegalEntityId, type OutletId, type TaxIdentitySnapshot } from '@makan/contracts';
import { legalEntityOn, versionOn, type LegalEntityRow, type OutletRow } from '../../organisation/domain/index.ts';

/**
 * The legal entity outlet `outlet` trades under on business day `date`, as the
 * key a decider loads its legal-entities row by: empty, which no row holds,
 * before the outlet's first.
 */
export const legalEntityKeyOn = (outlet: OutletRow | undefined, date: string | undefined): string =>
  (date === undefined ? undefined : versionOn(outlet?.legalEntity?.versions ?? [], date)?.legalEntityId) ?? '';

/**
 * What a test outlet with no legal entity in force bills under: its receipt
 * says so, and its sales never count. A live outlet with none takes no payment
 * (`no legal entity`), as with a missing tax setting. `brandId` stands in
 * only where the station holds no row of its outlet, as the demo shop's sample
 * data holds none.
 */
export const NO_LEGAL_ENTITY = {
  legalEntityId: LegalEntityId.parse('00000000-0000-7000-8000-000000000000'),
  brandId: BrandId.parse('00000000-0000-7000-8000-000000000000'),
  legalEntityName: 'Test outlet: no legal entity set',
  ssmNumber: 'not set',
  oldSsmNumber: null,
  tin: 'not set',
  sstRegistration: null,
} as const;

/**
 * The tax identity a bill of outlet `outlet` issued on business day `date`
 * carries (spec rule 8): the legal entity the outlet trades under that day and
 * the version of its details in force on it, its SST number only when its SST
 * registration covers the day. A test outlet with none bills under
 * NO_LEGAL_ENTITY; null on a live outlet with none.
 */
export function taxIdentityOn(
  outlet: OutletRow | undefined,
  legalEntity: LegalEntityRow | undefined,
  date: string,
  trading: { readonly mode: 'live' | 'test' } | undefined,
  outletId: OutletId,
): TaxIdentitySnapshot | null {
  const found = legalEntityOn(outlet?.legalEntity?.versions ?? [], legalEntity === undefined ? [] : [legalEntity], date);
  if (found === null || outlet === undefined) return trading?.mode === 'test' ? { ...NO_LEGAL_ENTITY, ...(outlet !== undefined && { brandId: BrandId.parse(outlet.brandId) }), outletId } : null;
  const at = { brandId: BrandId.parse(outlet.brandId), outletId };
  const { registeredName, ssmNumber, oldSsmNumber, tin, sst } = found.version.values;
  const covers = sst !== null && sst.from <= date && (sst.until === null || sst.until >= date);
  return { legalEntityId: found.legalEntity.legalEntityId, legalEntityName: registeredName, ssmNumber, oldSsmNumber, tin, sstRegistration: covers ? sst.number : null, ...at };
}
