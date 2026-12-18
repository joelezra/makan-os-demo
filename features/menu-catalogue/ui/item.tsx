import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  ButtonLink,
  Checkbox,
  FieldGrid,
  Form,
  Loading,
  MoneyField,
  Notice,
  NumberField,
  PhotoField,
  ProblemSummary,
  Row,
  Screen,
  Section,
  SelectField,
  SettingsSection,
  SignedOut,
  Stack,
  Text,
  TextField,
  Unanswered,
  askBeforeLeaving,
  canIssue,
  command,
  cropToSize,
  currentStaff,
  fieldProblem,
  marketFormat,
  newCommandId,
  publicMediaUrl,
  reader,
  rowsOf,
  sayNoAnswer,
  toSignIn,
  uploadMedia,
  useFreshSend,
  type CropView,
  type MarketFormat,
  type PageProps,
  type Problem,
  type SignedIn,
} from '@makan/command-center/kit';
import { href, marketOf } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { MEDIA_SLOTS, MENU, MENU_SECTIONS, STATION_SOURCES, routes } from '../domain/values.ts';
import {
  MOST_PICKS,
  SHOWN_GRAMS,
  addOnsGroup,
  amountZeroAllowed,
  anchorOf,
  blankGroup,
  bowlItemsOf,
  checkDraft,
  draftOf,
  emptyPriceDraft,
  groupBodyOf,
  groupDraftOf,
  groupsToSend,
  keptGroupOf,
  listingSendOf,
  listingTouched,
  ownListingOf,
  savedGroupOf,
  withOption,
  withSavedGroup,
  withoutOption,
  type Draft,
  type Found,
  type Group,
  type GroupDraft,
  type MenuItem,
  type OptionDraft,
  type PriceDraft,
  type Section as MenuSection,
} from './item-draft.ts';
import { ti } from './item-strings.ts';
import { t } from './strings.ts';

const menu = reader<typeof feature>(MENU.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

const IMAGE_SLOT = 'item-image';
const PHOTO = MEDIA_SLOTS[IMAGE_SLOT];

const KEPT_BY_EVERY_CROP = { width: 0.67, height: 0.56 } as const;

const CROPS_BY_SCREEN = {
  kioskBowl: { width: 8, height: 3 },
  kioskDrink: { width: 2, height: 1 },
  kioskCart: { width: 1, height: 1 },
  site: { width: 23, height: 20 },
} as const;
const CROPS_BY_SECTION: Readonly<Record<MenuSection, readonly (keyof typeof CROPS_BY_SCREEN)[]>> = {
  base: ['kioskBowl', 'kioskCart', 'site'],
  drink: ['kioskDrink', 'kioskCart', 'site'],
  'add-on': ['kioskCart', 'site'],
  spice: ['kioskCart', 'site'],
  ingredient: ['site'],
};

interface Loaded {
  readonly staff: SignedIn;
  readonly item: MenuItem;
  readonly items: readonly MenuItem[];
  readonly groups: readonly Group[];
  readonly format: MarketFormat;
}

const savedDraftOf = (loaded: Loaded): Draft => draftOf(loaded.format, loaded.item, loaded.groups);

/** `/menu/item/:itemId` (routes.item): one menu item, every part a customer meets, in sections with one save (docs/design/2026-12-15-ui-rules). */
export default function MenuItemPage({ groupId, params: { itemId } }: PageProps<typeof routes.item>) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [found, setFound] = useState<readonly Found[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [savedOnce, setSavedOnce] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoProblem, setPhotoProblem] = useState<string>();
  const setListing = useFreshSend(groupId, MENU.feature, 'set-listing');

  const load = useCallback(async () => {
    try {
      const [staff, items, groups, market] = await Promise.all([currentStaff(), menu.show(groupId, MENU.menuItems).then(rowsOf), menu.show(groupId, MENU.optionGroups).then(rowsOf), organisation.show(groupId, ORGANISATION.market).catch(() => null)]);
      if (staff === null) throw new SignedOut();
      const item = items.find((each) => each.itemId === itemId && each.active);
      if (item === undefined) {
        setFailed(ti.notFound);
        return;
      }
      const marketRow = market?.outcome === 'rows' ? market.rows[0] : undefined;
      const next = { staff, item, items, groups, format: marketFormat(marketOf(marketRow?.market)) };
      setLoaded(next);
      setDraft(savedDraftOf(next));
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailed(error instanceof Unanswered ? sayNoAnswer(error) : ti.loadFailed);
    }
  }, [groupId, itemId]);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = useMemo(() => loaded !== null && draft !== null && JSON.stringify(savedDraftOf(loaded)) !== JSON.stringify(draft), [loaded, draft]);
  useEffect(() => (changed ? askBeforeLeaving(ti.leave) : undefined), [changed]);

  if (loaded === null || draft === null)
    return (
      <Screen kind="office" configures title={ti.title(t.menu.title)} staff={{ groupId, who: null }}>
        {failed === undefined ? <Loading label={ti.loading} /> : <Notice tone="error">{failed}</Notice>}
      </Screen>
    );

  const { format, item, staff } = loaded;
  const own = ownListingOf(item);
  const section: MenuSection | null = own?.price.section ?? draft.price?.section ?? null;
  const minWidth = format.count(PHOTO.size.minWidth);
  const bowlItems = bowlItemsOf(loaded.items);
  const changes = canIssue(staff, MENU.feature, 'set-listing');
  const problemAt = (at: string): Problem | undefined => {
    const hit = found.find((each) => each.at === at);
    return hit === undefined ? undefined : fieldProblem(hit.message);
  };
  const edit = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setSavedOnce(false);
  };
  const editPrice = (next: Partial<PriceDraft>) => {
    if (draft.price !== null) edit({ price: { ...draft.price, ...next } as PriceDraft });
  };
  const editGroup = (key: string, next: Partial<GroupDraft>) => {
    edit({
      groups: draft.groups.map((group) => (group.key === key ? { ...group, ...next } : group)),
    });
  };
  const editOption = (group: GroupDraft, key: string, next: Partial<OptionDraft>) => {
    editGroup(group.key, {
      options: group.options.map((each) => (each.key === key ? { ...each, ...next } : each)),
    });
  };

  const pick = (file: File) => {
    setPhotoProblem(undefined);
    if (!(PHOTO.types as readonly string[]).includes(file.type)) {
      setPhotoProblem(ti.photo.wrongType);
      return;
    }
    setPhotoBusy(true);
    void (async () => {
      try {
        const cut = await cropToSize(file, PHOTO.size);
        if (!cut.ok) {
          setPhotoProblem(cut.why === 'too small' ? ti.photo.tooSmall(format.count(cut.width), format.count(cut.height), minWidth) : ti.photo.unreadable);
          return;
        }
        const uploaded = await uploadMedia(groupId, MENU.feature, IMAGE_SLOT, cut.picture);
        if (!uploaded.ok) {
          if (uploaded.status === 401) toSignIn();
          else setPhotoProblem(ti.photo.failed);
          return;
        }
        setDraft((typed) => (typed === null ? typed : { ...typed, image: uploaded.mediaId }));
        setSavedOnce(false);
      } catch (error) {
        setPhotoProblem(error instanceof Unanswered ? sayNoAnswer(error) : ti.photo.failed);
      } finally {
        setPhotoBusy(false);
      }
    })();
  };

  const save = async () => {
    const checked = checkDraft(format, draft);
    if (!checked.ok) {
      setFound(checked.found);
      setAttempt((count) => count + 1);
      return;
    }
    setFound([]);
    setFailure(undefined);
    setSaving(true);
    try {
      let working = draft;
      for (const { key } of groupsToSend(format, loaded.groups, working)) {
        const group = working.groups.find((each) => each.key === key);
        if (group === undefined) continue;
        const outcome = await command(groupId, MENU.feature, 'set-option-group', groupBodyOf(format, group), newCommandId());
        if (outcome.outcome === 'unauthenticated') throw new SignedOut();
        if (outcome.outcome !== 'accepted') {
          setFailure(outcome.outcome === 'not allowed' ? ti.ownerOnly : ti.saveFailed);
          return;
        }
        const saved = outcome.events.length === 0 ? keptGroupOf(group) : savedGroupOf(outcome.events[0]?.payload);
        if (saved === null) {
          setFailure(ti.saveFailed);
          return;
        }
        working = withSavedGroup(working, key, saved);
        setDraft(working);
      }
      const ids = working.groups.flatMap((group) => (group.optionGroupId === undefined ? [] : [group.optionGroupId]));
      if (working.image !== item.image) {
        const outcome = await command(groupId, MENU.feature, 'set-item-image', { itemId, image: working.image }, newCommandId());
        if (outcome.outcome === 'unauthenticated') throw new SignedOut();
        if (outcome.outcome !== 'accepted') {
          setFailure(outcome.outcome === 'not allowed' ? ti.ownerOnly : ti.saveFailed);
          return;
        }
      }
      if (listingTouched(savedDraftOf(loaded), working, ids)) {
        const typed = working;
        const listed = await setListing(
          () => menu.show(groupId, MENU.menuItems),
          (rows) => listingSendOf({ loaded: item, rows, saved: savedDraftOf(loaded), draft: typed, price: checked.price, groupIds: ids }),
        );
        if (listed.outcome === 'unauthenticated') throw new SignedOut();
        if (listed.outcome !== 'accepted') {
          setFailure(
            listed.outcome === 'not allowed'
              ? ti.ownerOnly
              : listed.outcome === 'stopped'
                ? listed.stop === 'changed elsewhere'
                  ? ti.changedElsewhere
                  : ti.notFound
                : listed.outcome === 'refused' && listed.refusal === 'tariff not whole per 50 g'
                  ? ti.price.notWhole
                  : ti.saveFailed,
          );
          return;
        }
      }
      setSavedOnce(true);
      await load();
    } catch (error) {
      if (error instanceof SignedOut) toSignIn();
      else setFailure(error instanceof Unanswered ? sayNoAnswer(error) : ti.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const shownPrice = (): string | null => {
    const p = draft.price;
    const sen = (typed: string) => amountZeroAllowed(format, typed);
    if (p === null) return null;
    if (p.section === 'base') {
      const per50 = sen(p.per50);
      const fixed = sen(p.fixed);
      return per50 === null || per50 === 0 ? null : t.menu.price.shown(format.money(per50), fixed === null || fixed === 0 ? null : format.money(fixed));
    }
    if (p.section === 'ingredient' && p.per === 'portion') {
      const per50 = sen(p.per50);
      return per50 === null || per50 === 0 ? null : t.menu.others.per50g(format.money(per50), Number.parseInt(p.grams, 10) || SHOWN_GRAMS);
    }
    if (p.section === 'ingredient') {
      const each = sen(p.piece);
      return each === null ? null : t.menu.others.each(format.money(each));
    }
    if (p.section === 'spice') return null;
    const unit = sen(p.unit);
    return unit === null ? null : t.menu.others.each(format.money(unit));
  };
  const shown = shownPrice();
  const unused = loaded.groups.filter((group) => !draft.groups.some((each) => each.optionGroupId === group.optionGroupId));
  const views: readonly CropView[] = (section === null ? [] : CROPS_BY_SECTION[section]).map((view) => ({ label: ti.photo.views[view], aspect: CROPS_BY_SCREEN[view] }));
  const isIngredient = section === 'ingredient';
  const problems = found.map((each) => ({ label: each.label, message: each.message, anchor: anchorOf(each.at) }));

  return (
    <Screen kind="office" configures title={ti.title(item.name)} lead={ti.lead} staff={{ groupId, who: staff }}>
      <Row>
        <ButtonLink variant="quiet" href={href(routes.menu, {})}>
          {ti.back}
        </ButtonLink>
      </Row>
      {!changes && <Notice tone="info">{ti.ownerOnly}</Notice>}
      <ProblemSummary problems={problems} attempt={attempt} />
      <Form label={ti.title(item.name)} submit={ti.save} busy={saving} busyLabel={ti.saving} failure={failure} onSubmit={() => void save()} bar={changed ? { note: ti.unsaved, tone: 'changed' } : savedOnce ? { note: ti.saved, tone: 'done' } : {}}>
        <SettingsSection title={ti.basics.title} lead={ti.basics.lead} testId="item-basics">
          <TextField label={ti.basics.name} hint={ti.basics.namesHint} value={item.name} readOnly disabled />
          {own === undefined ? (
            <>
              <Notice tone="info" announce={false}>
                {ti.basics.notOnSale}
              </Notice>
              <SelectField
                id={anchorOf('section')}
                label={ti.basics.sellsAs}
                hint={ti.basics.sellsAsHint}
                value={draft.price?.section ?? ''}
                error={problemAt('section')}
                onChange={(event) => {
                  const picked = MENU_SECTIONS.find((each) => each === event.target.value);
                  edit({ price: picked === undefined ? null : emptyPriceDraft(picked), site: false });
                }}
              >
                <option value="">{ti.basics.pickKind}</option>
                {MENU_SECTIONS.map((each) => (
                  <option key={each} value={each}>
                    {ti.sections[each]}
                  </option>
                ))}
              </SelectField>
            </>
          ) : (
            <Text tone="muted">{`${ti.basics.kind}: ${ti.sections[own.price.section]}`}</Text>
          )}
        </SettingsSection>

        <SettingsSection title={ti.photo.title} lead={ti.photo.lead} testId="item-photo">
          <PhotoField
            label={ti.photo.label}
            hint={ti.photo.hint(minWidth)}
            src={draft.image === null ? null : publicMediaUrl(groupId, MENU.feature, IMAGE_SLOT, draft.image)}
            size={PHOTO.size}
            safe={KEPT_BY_EVERY_CROP}
            views={views}
            accept={PHOTO.types}
            pickLabel={draft.image === null ? ti.photo.pick : ti.photo.change}
            removeLabel={ti.photo.remove}
            safeLabel={ti.photo.safe}
            busy={photoBusy}
            busyLabel={ti.photo.uploading}
            {...(photoProblem !== undefined && { error: photoProblem })}
            onPick={pick}
            onRemove={() => {
              edit({ image: null });
            }}
          />
        </SettingsSection>

        {draft.price !== null && (
          <SettingsSection title={ti.price.title} lead={ti.price.lead} testId="item-price">
            {draft.price.section === 'base' && (
              <>
                <FieldGrid>
                  <MoneyField
                    label={ti.price.per50g}
                    hint={ti.price.per50gHint}
                    format={format}
                    per={ti.price.perOf.fifty}
                    value={draft.price.per50}
                    error={problemAt('per50')}
                    anchor={anchorOf('per50')}
                    onChange={(per50) => {
                      editPrice({ per50 });
                    }}
                    testId="price-per50"
                  />
                  <MoneyField
                    label={ti.price.perBowl}
                    hint={ti.price.perBowlHint}
                    format={format}
                    per={ti.price.perOf.bowl}
                    value={draft.price.fixed}
                    error={problemAt('fixed')}
                    anchor={anchorOf('fixed')}
                    onChange={(fixed) => {
                      editPrice({ fixed });
                    }}
                  />
                </FieldGrid>
                <Checkbox
                  label={ti.price.spiceAsk}
                  hint={ti.price.spiceAskHint}
                  checked={draft.price.spice}
                  onChange={(event) => {
                    editPrice({ spice: event.target.checked });
                  }}
                />
              </>
            )}
            {(draft.price.section === 'add-on' || draft.price.section === 'drink') && (
              <MoneyField
                label={ti.price.unit}
                hint={ti.price.unitHint}
                format={format}
                per={ti.price.perOf.each}
                value={draft.price.unit}
                error={problemAt('unit')}
                    anchor={anchorOf('unit')}
                onChange={(unit) => {
                  editPrice({ unit });
                }}
              />
            )}
            {draft.price.section === 'spice' && (
              <NumberField
                label={ti.price.chillies}
                unit={ti.price.chilliesUnit}
                min={0}
                max={5}
                value={draft.price.chillies}
                error={problemAt('chillies')}
                    anchor={anchorOf('chillies')}
                onChange={(chillies) => {
                  editPrice({ chillies });
                }}
              />
            )}
            {draft.price.section === 'ingredient' && draft.price.per === 'portion' && (
              <FieldGrid>
                <MoneyField
                  label={ti.price.per50g}
                  hint={ti.price.per50gHint}
                  format={format}
                  per={ti.price.perOf.fifty}
                  value={draft.price.per50}
                  error={problemAt('per50')}
                    anchor={anchorOf('per50')}
                  onChange={(per50) => {
                    editPrice({ per50 });
                  }}
                />
                <NumberField
                  label={ti.price.portionGrams}
                  unit={ti.price.grams}
                  min={1}
                  max={10_000}
                  step={5}
                  value={draft.price.grams}
                  error={problemAt('grams')}
                    anchor={anchorOf('grams')}
                  onChange={(grams) => {
                    editPrice({ grams });
                  }}
                />
              </FieldGrid>
            )}
            {draft.price.section === 'ingredient' && draft.price.per === 'piece' && (
              <MoneyField
                label={ti.price.piece}
                format={format}
                per={ti.price.perOf.each}
                value={draft.price.piece}
                error={problemAt('piece')}
                    anchor={anchorOf('piece')}
                onChange={(piece) => {
                  editPrice({ piece });
                }}
              />
            )}
            {shown !== null && (
              <Notice tone="info" announce={false}>
                {ti.price.shownAs(shown)}
              </Notice>
            )}
          </SettingsSection>
        )}

        <SettingsSection title={ti.options.title} lead={ti.options.lead} testId="item-options">
          <Notice tone="info" announce={false}>
            {ti.options.notShownYet}
          </Notice>
          {draft.groups.length === 0 && <Text tone="muted">{ti.options.none}</Text>}
          {draft.groups.map((group) => {
            const min = Number.parseInt(group.min, 10);
            const max = Number.parseInt(group.max, 10);
            return (
              <Section
                key={group.key}
                look="inset"
                title={group.name === '' ? ti.options.templates.blank : group.name}
                {...(!Number.isNaN(min) &&
                  !Number.isNaN(max) && {
                    lead: ti.options.pickRule(min, max),
                  })}
                testId="option-group"
                aside={
                  <Button
                    type="button"
                    variant="quiet"
                    aria-label={ti.options.removeGroup(group.name)}
                    onClick={() => {
                      edit({
                        groups: draft.groups.filter((each) => each.key !== group.key),
                      });
                    }}
                  >
                    {ti.options.remove}
                  </Button>
                }
              >
                {group.optionGroupId !== undefined && <Text tone="caption">{ti.options.sharedNote}</Text>}
                <TextField
                  id={anchorOf(`${group.key}:name`)}
                  label={ti.options.groupName}
                  value={group.name}
                  error={problemAt(`${group.key}:name`)}
                  onChange={(event) => {
                    editGroup(group.key, { name: event.target.value });
                  }}
                />
                <FieldGrid>
                  <NumberField
                    label={ti.options.fewest}
                    unit={ti.options.picks}
                    min={0}
                    max={MOST_PICKS}
                    value={group.min}
                    error={problemAt(`${group.key}:min`)}
                    anchor={anchorOf(`${group.key}:min`)}
                    onChange={(typed) => {
                      editGroup(group.key, { min: typed });
                    }}
                  />
                  <NumberField
                    label={ti.options.most}
                    unit={ti.options.picks}
                    min={1}
                    max={MOST_PICKS}
                    value={group.max}
                    error={problemAt(`${group.key}:max`)}
                    anchor={anchorOf(`${group.key}:max`)}
                    onChange={(typed) => {
                      editGroup(group.key, { max: typed });
                    }}
                  />
                  <NumberField
                    label={ti.options.mostOfOne}
                    unit={ti.options.ofOne}
                    hint={ti.options.mostOfOneHint}
                    min={1}
                    max={MOST_PICKS}
                    value={group.mostOfOne}
                    error={problemAt(`${group.key}:mostOfOne`)}
                    anchor={anchorOf(`${group.key}:mostOfOne`)}
                    onChange={(typed) => {
                      editGroup(group.key, { mostOfOne: typed });
                    }}
                  />
                </FieldGrid>
                {group.options.map((each, index) => (
                  <FieldGrid key={each.key}>
                    <TextField
                      id={anchorOf(`${each.key}:name`)}
                      label={ti.options.optionName(index)}
                      value={each.name}
                      error={problemAt(`${each.key}:name`)}
                      onChange={(event) => {
                        editOption(group, each.key, {
                          name: event.target.value,
                        });
                      }}
                    />
                    <Stack gap="tight">
                      <MoneyField
                        label={ti.options.optionPrice(index)}
                        hint={index === 0 ? ti.options.free : undefined}
                        format={format}
                        value={each.price}
                        error={problemAt(`${each.key}:price`)}
                        anchor={anchorOf(`${each.key}:price`)}
                        onChange={(price) => {
                          editOption(group, each.key, { price });
                        }}
                      />
                      {group.options.length > 1 && (
                        <Button
                          type="button"
                          variant="quiet"
                          aria-label={ti.options.removeOption(each.name || ti.options.optionName(index))}
                          onClick={() => {
                            editGroup(group.key, withoutOption(group, each.key));
                          }}
                        >
                          {ti.options.remove}
                        </Button>
                      )}
                    </Stack>
                  </FieldGrid>
                ))}
                <Row>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      editGroup(group.key, withOption(group));
                    }}
                  >
                    {ti.options.addOption}
                  </Button>
                </Row>
                <SelectField
                  label={ti.options.defaultOption}
                  value={group.defaultKey ?? ''}
                  onChange={(event) => {
                    editGroup(group.key, {
                      defaultKey: event.target.value === '' ? null : event.target.value,
                    });
                  }}
                >
                  <option value="">{ti.options.noDefault}</option>
                  {group.options.map((each, index) => (
                    <option key={each.key} value={each.key}>
                      {each.name || ti.options.optionName(index)}
                    </option>
                  ))}
                </SelectField>
                {section === 'base' &&
                  (bowlItems.length === 0 && group.onlyWith === null ? (
                    <Text tone="caption">{ti.options.noBowlItems}</Text>
                  ) : (
                    <SelectField
                      id={anchorOf(`${group.key}:onlyWith`)}
                      label={ti.options.onlyWith}
                      hint={ti.options.onlyWithHint}
                      value={group.onlyWith ?? ''}
                      onChange={(event) => {
                        editGroup(group.key, { onlyWith: event.target.value === '' ? null : event.target.value });
                      }}
                    >
                      <option value="">{ti.options.everyBowl}</option>
                      {bowlItems.map((each) => (
                        <option key={each.itemId} value={each.itemId}>
                          {each.name}
                        </option>
                      ))}
                      {group.onlyWith !== null && !bowlItems.some((each) => each.itemId === group.onlyWith) && (
                        <option value={group.onlyWith}>{loaded.items.find((each) => each.itemId === group.onlyWith)?.name ?? group.onlyWith}</option>
                      )}
                    </SelectField>
                  ))}
              </Section>
            );
          })}
          <Stack gap="tight">
            <Text tone="strong">{ti.options.add}</Text>
            <Text tone="muted">{ti.options.addHint}</Text>
            <Row gap="tight">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  edit({ groups: [...draft.groups, addOnsGroup()] });
                }}
              >
                {ti.options.templates.addOns}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  edit({ groups: [...draft.groups, blankGroup()] });
                }}
              >
                {ti.options.makeOwn}
              </Button>
            </Row>
            {unused.length > 0 && (
              <SelectField
                label={ti.options.useExisting}
                value=""
                onChange={(event) => {
                  const group = unused.find((each) => each.optionGroupId === event.target.value);
                  if (group !== undefined)
                    edit({
                      groups: [...draft.groups, groupDraftOf(format, group)],
                    });
                }}
              >
                <option value="">{ti.options.noDefault}</option>
                {unused.map((group) => (
                  <option key={group.optionGroupId} value={group.optionGroupId}>
                    {group.name}
                  </option>
                ))}
              </SelectField>
            )}
          </Stack>
        </SettingsSection>

        <SettingsSection title={ti.availability.title} lead={ti.availability.lead} testId="item-availability">
          {isIngredient ? (
            <Text tone="muted">{ti.availability.ingredientHint}</Text>
          ) : (
            <Checkbox label={ti.availability.stations} hint={ti.availability.stationsHint} checked={own === undefined ? section !== null : STATION_SOURCES.every((source) => own.orderSources.includes(source))} disabled readOnly />
          )}
          <Checkbox
            label={ti.availability.site}
            hint={ti.availability.siteHint}
            checked={draft.site}
            disabled={isIngredient}
            onChange={(event) => {
              edit({ site: event.target.checked });
            }}
          />
        </SettingsSection>
      </Form>
    </Screen>
  );
}
