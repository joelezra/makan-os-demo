import { useCallback, useEffect, useState } from 'react';
import { Button, Chip, Loading, Notice, Screen, SelectField, SignedOut, Table, Text, Unanswered, command, currentStaff, marketFormat, newCommandId, reader, rowsOf, sayNoAnswer, toSignIn, type MarketFormat, type PageProps, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { marketAt, type Market } from '@makan/contracts/client';
import type { OutletRow, feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { MENU, MENU_SECTIONS, SELLS_OUT, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const menu = reader<typeof feature>(MENU.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

type MenuItem = ShownRow<typeof feature, typeof MENU.menuItems>;
type SoldOut = ShownRow<typeof feature, typeof MENU.soldOutItems>['items'][number];
type Section = (typeof SELLS_OUT)[number];

interface Group {
  readonly staff: SignedIn;
  readonly outlets: readonly OutletRow[];
  readonly market: Market | undefined;
}

/** A menu item an outlet can sell out of: still on the menu, and not a spice level. */
type Sellable = MenuItem & { readonly price: Extract<NonNullable<MenuItem['price']>, { readonly section: Section }>; readonly position: number };

const sellsOut = (item: MenuItem): item is Sellable => item.active && item.price !== null && item.position !== null && (SELLS_OUT as readonly string[]).includes(item.price.section);
const sectionRank = (item: Sellable) => MENU_SECTIONS.indexOf(item.price.section);

/** `/menu/sold-out` (routes.soldOut): the outlet's soups, add-ons and drinks, each on sale or sold out, with the button that marks it the other way. */
export default function SoldOutPage({ groupId }: PageProps<typeof routes.soldOut>) {
  const [group, setGroup] = useState<Group | null>(null);
  const [failed, setFailed] = useState<string>();
  const [outletId, setOutletId] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([currentStaff(), organisation.show(groupId, ORGANISATION.outlets, { limit: 500 }).then(rowsOf), organisation.show(groupId, ORGANISATION.market).then(rowsOf)]).then(
      ([staff, outlets, market]) => {
        if (staff === null) throw new SignedOut();
        setGroup({ staff, outlets, market: market[0]?.market });
      },
      (error: unknown) => {
        if (error instanceof SignedOut) toSignIn();
        else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : t.soldOut.loadFailed);
      },
    );
  }, [groupId]);

  // A live outlet before a test one, so the pilot's outlet comes first.
  const outlets = [...(group?.outlets ?? [])].sort((a, b) => Number(a.trading !== undefined) - Number(b.trading !== undefined));
  const outlet = outlets.find((row) => row.outletId === outletId) ?? outlets[0];

  return (
    <Screen kind="office" configures title={t.soldOut.title} lead={t.soldOut.lead} staff={{ groupId, who: group?.staff ?? null, outlet: outlet?.name ?? null }}>
      {failed !== undefined && <Notice tone="error">{failed}</Notice>}
      {failed === undefined && group === null && <Loading label={t.soldOut.loading} />}
      {group !== null && outlets.length === 0 && <Notice tone="info">{t.soldOut.noOutlet}</Notice>}
      {outlets.length > 1 && outlet !== undefined && (
        <SelectField
          label={t.soldOut.outlet}
          value={outlet.outletId}
          onChange={(event) => {
            setOutletId(event.target.value);
          }}
        >
          {outlets.map((row) => (
            <option key={row.outletId} value={row.outletId}>
              {row.trading === undefined ? row.name : t.soldOut.testOutlet(row.name)}
            </option>
          ))}
        </SelectField>
      )}
      {group !== null && outlet !== undefined && <Items key={outlet.outletId} groupId={groupId} outlet={outlet} format={marketFormat(marketAt(outlet, group.market))} />}
    </Screen>
  );
}

function Items({ groupId, outlet, format }: { readonly groupId: string; readonly outlet: OutletRow; readonly format: MarketFormat }) {
  const [items, setItems] = useState<readonly Sellable[] | null>(null);
  const [soldOut, setSoldOut] = useState<ReadonlyMap<string, SoldOut>>(new Map());
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string>();

  const load = useCallback(() => {
    Promise.all([menu.show(groupId, MENU.menuItems).then(rowsOf), menu.show(groupId, MENU.soldOutItems).then(rowsOf)]).then(
      ([menuRows, soldOutRows]) => {
        setItems(menuRows.filter(sellsOut).sort((a, b) => sectionRank(a) - sectionRank(b) || a.position - b.position));
        setSoldOut(new Map((soldOutRows.find((row) => row.outletId === outlet.outletId)?.items ?? []).map((item) => [item.itemId, item])));
      },
      () => {
        setFailed(true);
      },
    );
  }, [groupId, outlet.outletId]);

  useEffect(load, [load]);

  // Today's time alone, an earlier day's date too: a manager reads when it ran out at a glance.
  const since = (at: string) => t.soldOut.since(format.date(at) === format.date(new Date()) ? format.time(at) : `${format.dateShort(at)}, ${format.time(at)}`);

  const mark = async (item: MenuItem, to: 'sold out' | 'available') => {
    setBusy(item.itemId);
    setFailure(undefined);
    try {
      const outcome = await command(groupId, MENU.feature, to === 'sold out' ? 'mark-item-sold-out' : 'mark-item-available', { outletId: outlet.outletId, itemId: item.itemId }, newCommandId());
      if (outcome.outcome === 'unauthenticated') toSignIn();
      else if (outcome.outcome === 'refused') setFailure(t.soldOut.refused.takenOff);
      else if (outcome.outcome !== 'accepted') setFailure(t.soldOut.saveFailed);
    } catch (error) {
      setFailure(error instanceof Unanswered ? sayNoAnswer(error) : t.soldOut.saveFailed);
    }
    setBusy(null);
    load();
  };

  if (failed) return <Notice tone="error">{t.soldOut.loadFailed}</Notice>;
  if (items === null) return <Loading label={t.soldOut.loading} />;
  if (items.length === 0) return <Notice tone="info">{t.soldOut.empty}</Notice>;

  return (
    <>
      {failure !== undefined && <Notice tone="error">{failure}</Notice>}
      <Text tone="muted">{t.soldOut.count(items.filter((item) => soldOut.has(item.itemId)).length)}</Text>
      <Table
        rows={items}
        keyOf={(item) => item.itemId}
        rowTestId="sold-out-row"
        columns={[
          { label: t.soldOut.columns.item, cell: (item) => ({ text: item.name, note: t.soldOut.section[item.price.section] }) },
          {
            label: t.soldOut.columns.status,
            cell: (item) => {
              const out = soldOut.get(item.itemId);
              return out === undefined ? { text: <Chip tone="ok">{t.soldOut.onSale}</Chip> } : { text: <Chip tone="warn">{t.soldOut.soldOut}</Chip>, note: since(out.at) };
            },
          },
          {
            label: t.soldOut.columns.action,
            cell: (item) =>
              soldOut.has(item.itemId)
                ? {
                    text: (
                      <Button type="button" variant="secondary" aria-label={t.soldOut.markAvailableOf(item.name)} busy={busy === item.itemId} onClick={() => void mark(item, 'available')}>
                        {t.soldOut.markAvailable}
                      </Button>
                    ),
                  }
                : {
                    text: (
                      <Button type="button" variant="secondary" aria-label={t.soldOut.markSoldOutOf(item.name)} busy={busy === item.itemId} onClick={() => void mark(item, 'sold out')}>
                        {t.soldOut.markSoldOut}
                      </Button>
                    ),
                  },
          },
        ]}
      />
    </>
  );
}
