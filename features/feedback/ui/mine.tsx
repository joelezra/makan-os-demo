import { useEffect, useState } from 'react';
import { marketOf, type Market } from '@makan/contracts/client';
import { Chip, DockEntries, DockEntry, marketFormat, type BadgeTone, type SignedIn } from '@makan/command-center/kit';
import type { MineRow } from '../domain/index.ts';
import type { FeedbackStatus } from '../domain/values.ts';
import { t } from './strings.ts';
import { feedback } from './reads.ts';

export const STATUS_TONE: Readonly<Record<FeedbackStatus, BadgeTone>> = { new: 'brand', seen: 'neutral', 'in progress': 'warn', 'sent to github': 'ok', fixed: 'ok', "won't do": 'muted' };
export const KIND_TONE = { bug: 'brand', idea: 'neutral', blocker: 'warn' } as const satisfies Record<MineRow['kind'], BadgeTone>;

/** The sender's own items, newest first, with their status and the replies: the toolkit's My feedback. */
export function Mine({ staff, market }: { readonly staff: SignedIn; readonly market: Market | null }) {
  const [rows, setRows] = useState<readonly MineRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    feedback.show(staff.groupId, 'my-feedback', { limit: 30 })
      .then((answer) => {
        if (!live) return;
        if (answer.outcome === 'rows') setRows(answer.rows);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [staff.groupId]);

  if (failed) return <DockEntries label={t.mine.title} empty={t.mine.loadFailed} />;
  if (rows === null) return <DockEntries label={t.mine.title} empty="…" />;
  if (rows.length === 0) return <DockEntries label={t.mine.title} empty={t.mine.empty} />;
  const format = marketFormat(marketOf(market ?? undefined));
  return (
    <DockEntries label={t.mine.title}>
      {rows.map((row) => (
        <DockEntry
          key={row.feedbackId}
          chips={
            <>
              <Chip tone={KIND_TONE[row.kind]}>{t.kinds[row.kind]}</Chip>
              <Chip tone={STATUS_TONE[row.status]}>{t.statuses[row.status]}</Chip>
            </>
          }
          when={format.dateTime(row.givenAt)}
          text={row.description}
          notes={row.replies.map((reply) => ({ key: reply.at, label: t.mine.reply, text: reply.reply }))}
        />
      ))}
    </DockEntries>
  );
}
