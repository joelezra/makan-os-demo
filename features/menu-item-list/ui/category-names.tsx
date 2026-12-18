import { useRef, useState } from 'react';
import { Button, Chip, FieldGrid, Form, Notice, Row, Section, Table, TextField, Unanswered, issuer, newCommandId, reader, sayNoAnswer, sayRefusal, toSignIn, useShown, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import type { feature } from '../domain/index.ts';
import { MENU_ITEM_LIST } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>(MENU_ITEM_LIST.feature);
const sends = issuer<typeof feature>(MENU_ITEM_LIST.feature);

type Category = ShownRow<typeof feature, typeof MENU_ITEM_LIST.categories>['categories'][number];

const MOST_NAME_CHARS = 40;

interface Naming {
  readonly category: Category;
  readonly nameMs: string;
  readonly nameZh: string;
}

/** The items page's category names: each category that holds an item, with its Malay and Chinese names for the ordering site; the owner names one, and anyone else only reads. */
export function CategoryNames({ groupId, staff }: { readonly groupId: string; readonly staff: SignedIn | null }) {
  const list = useShown(reads, groupId, MENU_ITEM_LIST.categories);
  const [naming, setNaming] = useState<Naming>();
  const [saving, setSaving] = useState<{ readonly busy: boolean; readonly failure?: string }>({ busy: false });
  const pending = useRef<string | null>(null);
  const categories = (list.rows[0]?.categories ?? []).filter((category) => category.menuItemIds.length > 0).sort((a, b) => a.category.localeCompare(b.category));
  const changes = sends.canIssue(staff, 'set category local names');

  const save = async (now: Naming) => {
    const nameMs = now.nameMs.trim();
    const nameZh = now.nameZh.trim();
    pending.current ??= newCommandId();
    setSaving({ busy: true });
    const answer = await sends.issue(groupId, 'set category local names', { category: now.category.category, nameMs: nameMs === '' ? null : nameMs, nameZh: nameZh === '' ? null : nameZh }, pending.current, { rereads: [MENU_ITEM_LIST.categories] });
    if (answer instanceof Unanswered) {
      setSaving({ busy: false, failure: sayNoAnswer(answer) });
      return;
    }
    pending.current = null;
    if (answer.outcome === 'unauthenticated') toSignIn();
    else if (answer.outcome === 'accepted') {
      setSaving({ busy: false });
      setNaming(undefined);
    } else if (answer.outcome !== 'refused') setSaving({ busy: false, failure: t.categories.saveFailed });
    else setSaving({ busy: false, failure: answer.refusal === 'unknown category' ? t.categories.empty : sayRefusal(answer.refusal) });
  };

  return (
    <Section icon="names" title={t.categories.title} lead={t.categories.lead} testId="category-section">
      {list.state === 'failed' && <Notice tone="error">{t.categories.loadFailed}</Notice>}
      {list.state === 'rows' && categories.length === 0 && <Notice tone="info">{t.categories.none}</Notice>}
      {categories.length > 0 && (
        <Table
          rows={categories}
          keyOf={(category) => category.category}
          rowTestId="category-row"
          columns={[
            { label: t.categories.columns.category, cell: (category) => ({ text: category.category, note: t.categories.count(category.menuItemIds.length) }) },
            {
              label: t.categories.namesColumn,
              phone: 'under',
              cell: (category) => ({
                text: (
                  <Row gap="tight">
                    <Chip tone={category.nameMs === null ? 'muted' : 'ok'}>{category.nameMs === null ? t.categories.noMs : t.categories.msName(category.nameMs)}</Chip>
                    <Chip tone={category.nameZh === null ? 'muted' : 'ok'}>{category.nameZh === null ? t.categories.noZh : t.categories.zhName(category.nameZh)}</Chip>
                  </Row>
                ),
              }),
            },
            ...(changes
              ? [
                  {
                    label: t.categories.columns.action,
                    phone: 'end' as const,
                    cell: (category: Category) => ({
                      text: (
                        <Button
                          type="button"
                          variant="secondary"
                          aria-label={t.categories.nameOf(category.category)}
                          onClick={() => {
                            setNaming({ category, nameMs: category.nameMs ?? '', nameZh: category.nameZh ?? '' });
                            setSaving({ busy: false });
                            pending.current = null;
                          }}
                        >
                          {t.categories.name}
                        </Button>
                      ),
                    }),
                  },
                ]
              : []),
          ]}
        />
      )}
      {naming !== undefined && (
        <Section look="edit" title={t.categories.nameOf(naming.category.category)} lead={t.categories.hint}>
          <Form
            label={t.categories.nameOf(naming.category.category)}
            submit={t.categories.save}
            busy={saving.busy}
            busyLabel={t.items.saving}
            failure={saving.failure}
            onSubmit={() => void save(naming)}
            also={
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setNaming(undefined);
                }}
              >
                {t.items.cancel}
              </Button>
            }
          >
            <FieldGrid>
              <TextField
                label={t.categories.columns.ms}
                optionalLabel={t.items.optional}
                autoComplete="off"
                maxLength={MOST_NAME_CHARS}
                value={naming.nameMs}
                onChange={(event) => {
                  setNaming({ ...naming, nameMs: event.target.value });
                }}
              />
              <TextField
                label={t.categories.columns.zh}
                optionalLabel={t.items.optional}
                autoComplete="off"
                maxLength={MOST_NAME_CHARS}
                value={naming.nameZh}
                onChange={(event) => {
                  setNaming({ ...naming, nameZh: event.target.value });
                }}
              />
            </FieldGrid>
          </Form>
        </Section>
      )}
    </Section>
  );
}
