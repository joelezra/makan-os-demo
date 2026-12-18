import { useRef, useState } from 'react';
import { Button, Chip, FieldGrid, Form, Kpi, KpiRow, Notice, Row, Screen, Section, Table, TextField, ToSignIn, Unanswered, issuer, newCommandId, reader, sayNoAnswer, sayRefusal, toSignIn, useShown, useStaffSession, type PageProps, type ShownRow } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { MENU_ITEM_LIST, MENU_ITEM_SOURCES, MOST_SOURCE_ID_CHARS, type MenuItemSource, type routes } from '../domain/values.ts';
import { CategoryNames } from './category-names.tsx';
import { t } from './strings.ts';

const reads = reader<typeof feature>(MENU_ITEM_LIST.feature);
const sends = issuer<typeof feature>(MENU_ITEM_LIST.feature);

type Item = ShownRow<typeof feature, typeof MENU_ITEM_LIST.items>;
type Typed = Record<MenuItemSource, string>;

const typedOf = (item: Item): Typed => ({ feedme: item.sourceIds.feedme ?? '', storehub: item.sourceIds.storehub ?? '' });

/** `/menu/items` (routes.items): the group's menu items with their PLU codes and FeedMe and StoreHub ids, and a form that gives an item its ids; then each category with its Malay and Chinese names for the ordering site. */
export default function ItemsPage({ groupId }: PageProps<typeof routes.items>) {
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const list = useShown(reads, groupId, MENU_ITEM_LIST.items);
  const [editing, setEditing] = useState<{ readonly item: Item; readonly typed: Typed }>();
  const [saving, setSaving] = useState<{ readonly busy: boolean; readonly failure?: string }>({ busy: false });
  const pending = useRef<string | null>(null);
  const items = list.rows.filter((item) => item.active).sort((a, b) => a.name.localeCompare(b.name));
  const changes = sends.canIssue(staff, 'set menu item source ids');

  const save = async (item: Item, typed: Typed) => {
    const given = Object.fromEntries(MENU_ITEM_SOURCES.flatMap((system) => {
      const now = typed[system].trim();
      return now === (item.sourceIds[system] ?? '') ? [] : [[system, now === '' ? null : now]];
    }));
    pending.current ??= newCommandId();
    setSaving({ busy: true });
    const answer = await sends.issue(groupId, 'set menu item source ids', { itemId: item.itemId, ...given }, pending.current, { rereads: [MENU_ITEM_LIST.items] });
    if (answer instanceof Unanswered) {
      setSaving({ busy: false, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') {
      setSaving({ busy: false });
      setEditing(undefined);
    } else if (answer.outcome !== 'refused') setSaving({ busy: false, failure: t.items.saveFailed });
    else if (answer.refusal === 'source id taken') {
      const detail = answer.detail ?? {};
      const system = MENU_ITEM_SOURCES.find((one) => one === detail['sourceId.system']) ?? 'feedme';
      const holder = list.rows.find((one) => one.itemId === detail['itemId']);
      setSaving({ busy: false, failure: t.items.idTaken(t.items.systems[system], String(detail['sourceId.id'] ?? ''), holder?.name ?? t.items.anotherItem) });
    } else setSaving({ busy: false, failure: answer.refusal === 'item deactivated' || answer.refusal === 'unknown item' ? t.items.takenOff : sayRefusal(answer.refusal) });
  };

  return (
    <Screen kind="office" configures title={t.items.title} lead={t.items.lead} staff={{ groupId, who: staff }}>
      {list.state === 'signed out' && <ToSignIn />}
      {list.state === 'failed' && <Notice tone="error">{t.items.loadFailed}</Notice>}
      {list.state === 'rows' && items.length === 0 && <Notice tone="info">{t.items.empty}</Notice>}
      {items.length > 0 && (
        <KpiRow across>
          <Kpi label={t.items.overview.items} value={String(items.length)} testId="item-count" />
          {MENU_ITEM_SOURCES.map((system) => (
            <Kpi key={system} label={t.items.overview[system]} value={String(items.filter((item) => (item.sourceIds[system] ?? null) !== null).length)} note={t.items.overview.ofAll(items.length)} testId={`${system}-count`} />
          ))}
        </KpiRow>
      )}
      {items.length > 0 && (
        <Section icon="items" title={t.items.listTitle} lead={t.items.listLead} testId="item-section">
          <Table
            rows={items}
            keyOf={(item) => item.itemId}
            rowTestId="menu-item-row"
            columns={[
              { label: t.items.columns.name, cell: (item) => ({ text: item.name, note: item.code === null ? t.items.noCode : t.items.code(item.code) }) },
              {
                label: t.items.idsColumn,
                phone: 'under',
                cell: (item) => ({
                  text: (
                    <Row gap="tight">
                      {MENU_ITEM_SOURCES.map((system) => {
                        const id = item.sourceIds[system] ?? null;
                        return (
                          <Chip key={system} tone={id === null ? 'muted' : 'ok'}>
                            {id === null ? t.items.noIdIn[system] : t.items.idIn[system](id)}
                          </Chip>
                        );
                      })}
                    </Row>
                  ),
                }),
              },
              ...(changes
                ? [
                    {
                      label: t.items.columns.action,
                      phone: 'end' as const,
                      cell: (item: Item) => ({
                        text: (
                          <Button
                            type="button"
                            variant="secondary"
                            aria-label={t.items.giveIdsOf(item.name)}
                            onClick={() => {
                              setEditing({ item, typed: typedOf(item) });
                              setSaving({ busy: false });
                            }}
                          >
                            {t.items.giveIds}
                          </Button>
                        ),
                      }),
                    },
                  ]
                : []),
            ]}
          />
          {editing !== undefined && (
            <Section look="edit" title={t.items.giveIdsOf(editing.item.name)} lead={t.items.editLead}>
              <Form
                label={t.items.giveIdsOf(editing.item.name)}
                submit={t.items.save}
                busy={saving.busy}
                busyLabel={t.items.saving}
                failure={saving.failure}
                onSubmit={() => void save(editing.item, editing.typed)}
                also={
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setEditing(undefined);
                    }}
                  >
                    {t.items.cancel}
                  </Button>
                }
              >
                <FieldGrid>
                  {MENU_ITEM_SOURCES.map((system) => (
                    <TextField
                      key={system}
                      label={t.items.systems[system]}
                      optionalLabel={t.items.optional}
                      width="short"
                      autoComplete="off"
                      maxLength={MOST_SOURCE_ID_CHARS}
                      value={editing.typed[system]}
                      onChange={(event) => {
                        setEditing({ ...editing, typed: { ...editing.typed, [system]: event.target.value } });
                      }}
                    />
                  ))}
                </FieldGrid>
              </Form>
            </Section>
          )}
        </Section>
      )}
      <CategoryNames groupId={groupId} staff={staff} />
    </Screen>
  );
}
