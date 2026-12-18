import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Loading, Notice, Screen, SelectField, SignedOut, Unanswered, currentStaff, marketFormat, reader, rowsOf, sayNoAnswer, toSignIn, type MarketFormat, type SignedIn } from '@makan/command-center/kit';
import { marketAt, type Market } from '@makan/contracts/client';
import type { OutletRow, feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { t } from './cc-strings.ts';

const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

/** The outlet a command-center page of the ordering site is about, with who is signed in and the outlet's market. */
export interface AtOutlet {
  readonly groupId: string;
  readonly staff: SignedIn;
  readonly outlet: OutletRow;
  readonly format: MarketFormat;
}

interface Group {
  readonly staff: SignedIn;
  readonly outlets: readonly OutletRow[];
  readonly market: Market | undefined;
}

/**
 * A command-center page of the ordering site: the staff frame, the outlet
 * picker when the staff member sees more than one outlet (a live outlet
 * before a test one), and the page for the outlet picked, drawn again from
 * the start when another is picked.
 */
export function OutletPage({ groupId, title, lead, configures = false, children }: { readonly groupId: string; readonly title: string; readonly lead: string; readonly configures?: boolean; readonly children: (at: AtOutlet) => ReactNode }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [failed, setFailed] = useState<string>();
  const [outletId, setOutletId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [staff, outlets, market] = await Promise.all([currentStaff(), organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then(rowsOf), organisation.show(groupId, ORGANISATION.market).then(rowsOf)]);
        if (staff === null) throw new SignedOut();
        setGroup({ staff, outlets, market: market[0]?.market });
      } catch (error) {
        if (error instanceof SignedOut) toSignIn();
        else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : t.common.loadFailed);
      }
    })();
  }, [groupId]);

  const outlets = [...(group?.outlets ?? [])].sort((a, b) => Number(a.trading !== undefined) - Number(b.trading !== undefined));
  const outlet = outlets.find((row) => row.outletId === outletId) ?? outlets[0];
  const at: AtOutlet | null = group === null || outlet === undefined ? null : { groupId, staff: group.staff, outlet, format: marketFormat(marketAt(outlet, group.market)) };

  return (
    <Screen kind="office" title={title} lead={lead} configures={configures} staff={{ groupId, who: group?.staff ?? null, outlet: outlet?.name ?? null }}>
      {failed !== undefined && <Notice tone="error">{failed}</Notice>}
      {failed === undefined && group === null && <Loading label={t.common.loading} />}
      {group !== null && outlets.length === 0 && <Notice tone="info">{t.common.noOutlet}</Notice>}
      {outlets.length > 1 && outlet !== undefined && (
        <SelectField
          width="choice"
          label={t.common.outlet}
          value={outlet.outletId}
          onChange={(event) => {
            setOutletId(event.target.value);
          }}
        >
          {outlets.map((row) => (
            <option key={row.outletId} value={row.outletId}>
              {row.trading === undefined ? row.name : t.common.testOutlet(row.name)}
            </option>
          ))}
        </SelectField>
      )}
      {at !== null && <Fragment key={at.outlet.outletId}>{children(at)}</Fragment>}
    </Screen>
  );
}

/** A whole number typed into a field within its bounds, null when the field is left empty and `empty` allows it, or the words that say what to type. */
export function numberTyped(typed: string, min: number, max: number, empty: boolean): { readonly value: number | null } | { readonly problem: string } {
  const trimmed = typed.trim();
  if (trimmed === '' && empty) return { value: null };
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return Number.isInteger(value) && value >= min && value <= max ? { value } : { problem: t.settings.wholeNumber(min, max) };
}
