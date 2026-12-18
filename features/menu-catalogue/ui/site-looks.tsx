import { useRef, useState } from 'react';
import { Button, Chip, Form, Notice, Section, SelectField, Table, TextField, Unanswered, issuer, newCommandId, sayNoAnswer, sayRefusal, toSignIn, type Issued, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { MENU_ITEM_LIST } from '../../menu-item-list/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { LOOK_SHAPES, MENU } from '../domain/values.ts';
import { t } from './strings.ts';

const sends = issuer<typeof feature>(MENU.feature);

type MenuItem = ShownRow<typeof feature, typeof MENU.menuItems>;
type Listing = MenuItem['listings'][number];
type Shape = (typeof LOOK_SHAPES)[number];

interface Tray {
  readonly item: MenuItem;
  readonly listing: Listing;
}

const SITE = 'ordering site';
const COLOUR = /^#[0-9a-f]{6}$/;
const MOST_COLOURS = 3;
const MOST_CABINETS = 20;
const MOST_POSITION = 999;

const onSite = (listing: Listing): boolean => listing.orderSources.includes(SITE);

const siteItems = (items: readonly MenuItem[]): MenuItem[] => items.filter((item) => item.active && item.listings.some(onSite)).sort((a, b) => a.name.localeCompare(b.name));

const traysOf = (items: readonly MenuItem[]): Tray[] =>
  items
    .filter((item) => item.active)
    .flatMap((item) => item.listings.filter((listing) => listing.price.section === 'ingredient' && onSite(listing)).map((listing) => ({ item, listing })))
    .sort((a, b) => {
      const at = a.listing.cabinetPlace;
      const bt = b.listing.cabinetPlace;
      if (at === null || bt === null) return Number(at === null) - Number(bt === null) || a.item.name.localeCompare(b.item.name);
      return at.cabinet - bt.cabinet || at.trayPosition - bt.trayPosition;
    });

const lookOf = (item: MenuItem): string => (item.look === null ? t.menu.site.noLook : t.menu.site.lookShown(t.menu.site.shapes[item.look.shape], item.look.colours.join(' ')));

const placeOf = (listing: Listing): string => (listing.cabinetPlace === null ? t.menu.site.noPlace : t.menu.site.placeShown(String(listing.cabinetPlace.cabinet), String(listing.cabinetPlace.trayPosition)));

const wholeIn = (typed: string, least: number, most: number): number | null => {
  const now = typed.trim();
  if (!/^\d+$/.test(now)) return null;
  const n = Number(now);
  return n >= least && n <= most ? n : null;
};

interface Looking {
  readonly item: MenuItem;
  readonly shape: Shape | '';
  readonly colours: string;
}

interface Placing {
  readonly tray: Tray;
  readonly cabinet: string;
  readonly position: string;
}

interface Saving {
  readonly busy: boolean;
  readonly failure?: string;
}

/** The menu page's ordering-site sections: each item on the ordering site with its look (a shape and up to three colours), and each ingredient tray with its place in the cabinets, in cabinet order; the owner changes either, and anyone else only reads. */
export function SiteLooks({ groupId, items, staff, reload }: { readonly groupId: string; readonly items: readonly MenuItem[]; readonly staff: SignedIn | null; readonly reload: () => Promise<void> }) {
  const [looking, setLooking] = useState<Looking>();
  const [placing, setPlacing] = useState<Placing>();
  const [saving, setSaving] = useState<Saving>({ busy: false });
  const pending = useRef<string | null>(null);
  const shown = siteItems(items);
  const trays = traysOf(items);
  const changesLook = sends.canIssue(staff, 'set menu item look');
  const changesPlace = sends.canIssue(staff, 'set cabinet place');

  const finish = async (answer: Issued<typeof feature, 'set menu item look' | 'set cabinet place'>) => {
    if (answer instanceof Unanswered) {
      setSaving({ busy: false, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') {
      setSaving({ busy: false });
      setLooking(undefined);
      setPlacing(undefined);
      await reload();
    } else if (answer.outcome === 'not allowed') setSaving({ busy: false, failure: t.menu.ownerOnly });
    else if (answer.outcome !== 'refused') setSaving({ busy: false, failure: t.menu.saveFailed });
    else if (answer.refusal === 'unknown item' || answer.refusal === MENU_ITEM_LIST.itemDeactivated || answer.refusal === 'unknown listing' || answer.refusal === 'not an ingredient listing') setSaving({ busy: false, failure: t.menu.site.takenOff });
    else setSaving({ busy: false, failure: sayRefusal(answer.refusal) });
  };

  const saveLook = async (now: Looking) => {
    const colours = now.colours.trim().toLowerCase().split(/[\s,]+/).filter((one) => one !== '');
    if (now.shape !== '' && (colours.length === 0 || colours.length > MOST_COLOURS || !colours.every((one) => COLOUR.test(one)))) {
      setSaving({ busy: false, failure: t.menu.site.notColours });
      return;
    }
    pending.current ??= newCommandId();
    setSaving({ busy: true });
    const look = now.shape === '' ? null : { shape: now.shape, colours };
    await finish(await sends.issue(groupId, 'set menu item look', { itemId: now.item.itemId, look }, pending.current));
  };

  const savePlace = async (now: Placing) => {
    const out = now.cabinet.trim() === '' && now.position.trim() === '';
    const cabinet = wholeIn(now.cabinet, 1, MOST_CABINETS);
    const trayPosition = wholeIn(now.position, 0, MOST_POSITION);
    if (!out && (cabinet === null || trayPosition === null)) {
      setSaving({ busy: false, failure: t.menu.site.notPlace(MOST_CABINETS) });
      return;
    }
    pending.current ??= newCommandId();
    setSaving({ busy: true });
    const place = out || cabinet === null || trayPosition === null ? null : { cabinet, trayPosition };
    await finish(await sends.issue(groupId, 'set cabinet place', { itemId: now.tray.item.itemId, listingId: now.tray.listing.listingId, place }, pending.current));
  };

  return (
    <>
      <Section icon="site" title={t.menu.site.looksTitle} lead={t.menu.site.looksLead} testId="look-section">
        {shown.length === 0 ? (
          <Notice tone="info">{t.menu.site.empty}</Notice>
        ) : (
          <Table
            rows={shown}
            keyOf={(item) => item.itemId}
            rowTestId="look-row"
            columns={[
              { label: t.menu.site.columns.item, cell: (item) => ({ text: item.name }) },
              { label: t.menu.site.columns.look, phone: 'under', cell: (item) => ({ text: lookOf(item) }) },
              ...(changesLook
                ? [
                    {
                      label: t.menu.site.columns.action,
                      phone: 'end' as const,
                      cell: (item: MenuItem) => ({
                        text: (
                          <Button
                            type="button"
                            variant="secondary"
                            aria-label={t.menu.site.setLookOf(item.name)}
                            onClick={() => {
                              setPlacing(undefined);
                              setLooking({ item, shape: item.look?.shape ?? '', colours: item.look?.colours.join(' ') ?? '' });
                              setSaving({ busy: false });
                              pending.current = null;
                            }}
                          >
                            {t.menu.site.setLook}
                          </Button>
                        ),
                      }),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {looking !== undefined && (
          <Section look="edit" title={t.menu.site.setLookOf(looking.item.name)}>
          <Form label={t.menu.site.setLookOf(looking.item.name)} submit={t.menu.site.saveLook} busy={saving.busy} busyLabel={t.menu.price.saving} failure={saving.failure} onSubmit={() => void saveLook(looking)}>
            <SelectField
              label={t.menu.site.shape}
              value={looking.shape}
              onChange={(event) => {
                const shape = LOOK_SHAPES.find((one) => one === event.target.value) ?? '';
                setLooking({ ...looking, shape });
              }}
            >
              <option value="">{t.menu.site.noShape}</option>
              {LOOK_SHAPES.map((shape) => (
                <option key={shape} value={shape}>
                  {t.menu.site.shapes[shape]}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t.menu.site.colours}
              hint={t.menu.site.coloursHint}
              autoComplete="off"
              value={looking.colours}
              onChange={(event) => {
                setLooking({ ...looking, colours: event.target.value });
              }}
            />
          </Form>
          </Section>
        )}
      </Section>
      <Section icon="trays" title={t.menu.site.traysTitle} lead={t.menu.site.traysLead} testId="tray-section">
        {trays.length === 0 ? (
          <Notice tone="info">{t.menu.site.noTrays}</Notice>
        ) : (
          <Table
            rows={trays}
            keyOf={(tray) => `${tray.item.itemId}:${tray.listing.listingId}`}
            rowTestId="tray-row"
            columns={[
              { label: t.menu.site.columns.item, cell: (tray) => ({ text: tray.item.name }) },
              { label: t.menu.site.columns.place, phone: 'under', cell: (tray) => ({ text: <Chip>{placeOf(tray.listing)}</Chip> }) },
              ...(changesPlace
                ? [
                    {
                      label: t.menu.site.columns.action,
                      phone: 'end' as const,
                      cell: (tray: Tray) => ({
                        text: (
                          <Button
                            type="button"
                            variant="secondary"
                            aria-label={t.menu.site.placeOf(tray.item.name)}
                            onClick={() => {
                              setLooking(undefined);
                              const place = tray.listing.cabinetPlace;
                              setPlacing({ tray, cabinet: place === null ? '' : String(place.cabinet), position: place === null ? '' : String(place.trayPosition) });
                              setSaving({ busy: false });
                              pending.current = null;
                            }}
                          >
                            {t.menu.site.place}
                          </Button>
                        ),
                      }),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {placing !== undefined && (
          <Section look="edit" title={t.menu.site.placeOf(placing.tray.item.name)}>
          <Form label={t.menu.site.placeOf(placing.tray.item.name)} submit={t.menu.site.savePlace} busy={saving.busy} busyLabel={t.menu.price.saving} failure={saving.failure} onSubmit={() => void savePlace(placing)}>
            <TextField
              label={t.menu.site.cabinet}
              hint={t.menu.site.placeHint}
              width="short"
              inputMode="numeric"
              autoComplete="off"
              value={placing.cabinet}
              onChange={(event) => {
                setPlacing({ ...placing, cabinet: event.target.value });
              }}
            />
            <TextField
              label={t.menu.site.position}
              width="short"
              inputMode="numeric"
              autoComplete="off"
              value={placing.position}
              onChange={(event) => {
                setPlacing({ ...placing, position: event.target.value });
              }}
            />
          </Form>
          </Section>
        )}
      </Section>
    </>
  );
}
