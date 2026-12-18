import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRetrying } from './api.ts';
import { QrCode } from './codes.tsx';
import { CheckCircle } from './glyphs.tsx';
import { Button } from './controls.tsx';
import { useInBox, useLevel } from './scope.ts';
import { Heading } from './screen.tsx';
import { strings } from './strings.ts';
import { UiBadge, type BadgeTone } from './ui/badge.tsx';
import { cn } from './ui/cn.ts';

/**
 * What a page shows inside its sections: a loading line, columns, counts
 * as bars, label and value pairs, a table, a chip, a ticket (a value stub
 * beside its terms) and a disclosure; and the reconnecting line over every page. Each takes words and data; none takes
 * a class.
 */

export function Spinner() {
  return <span className="inline-block size-s4 shrink-0 animate-spin rounded-chip border-2 border-current border-r-transparent" aria-hidden="true" />;
}

/** A wait, said in words: `role="status"`, so a screen reader hears it. */
export function Loading({ label }: { readonly label: string }) {
  return (
    <p className="flex items-center gap-s2 text-ink-2" role="status">
      <Spinner />
      {label}
    </p>
  );
}

/**
 * One calm line at the bottom of every page while a command or a read waits to retry (kit/api.ts), in place of an error; nothing while none does.
 * A call that has waited STILL_TRYING_AFTER_MS says more: what to check when there is no connection, or that it is taking longer when the fault is on our side.
 */
export function Reconnecting() {
  const retrying = useRetrying();
  if (retrying === null) return null;
  const words = !retrying.slow ? strings.common.reconnecting : retrying.why === 'our side' ? strings.common.stillTryingOurSide : strings.common.stillTrying;
  return (
    <p
      className={cn(
        // At the bottom, where the kit's Toast sits: the header and the page's title stay whole, clear of the phone's home indicator and the staff status bar.
        'fixed inset-x-s4 bottom-[calc(env(safe-area-inset-bottom)+var(--statusbar-h)+var(--over-tabbar,0rem)+var(--over-dock,0rem)+var(--s4))] z-40 mx-auto flex items-center gap-s2 rounded-card border border-line bg-surface px-s4 py-s2 text-ink-2 shadow-float print:hidden',
        // Above what else rests at the foot of a staff page: the tab bar on a phone, and the floating dock (glass.tsx), which rests in the bottom corner within s8 of the foot.
        '[:root:has([data-tabbar])_&]:max-tablet:[--over-tabbar:var(--tabbar-h)] [:root:has(.gl-dock:not([data-hidden]))_&]:[--over-dock:var(--s8)]',
        // The longer words take the width of a guest page's card (30rem less its gutters), so two rows read as one block.
        retrying.slow ? 'max-w-[calc(30rem-var(--s4)*2)] text-balance' : 'w-fit max-w-full',
      )}
      role="status"
      data-testid="reconnecting"
    >
      <Spinner />
      {words}
    </p>
  );
}

/** Two columns from a desk's width, one on a phone; each column a stack. */
export function Columns({ children }: { readonly children: readonly [ReactNode, ReactNode] }) {
  return (
    <div className="grid grid-cols-1 items-start gap-s4 desk:grid-cols-2">
      <div className="flex flex-col gap-s4">{children[0]}</div>
      <div className="flex flex-col gap-s4">{children[1]}</div>
    </div>
  );
}

/** Counts as bars against the largest (or `max`): label, bar, number, the number written by `count` (the page's MarketFormat). None says `empty`. */
export function Bars({ items, max, count, empty }: { readonly items: readonly { readonly label: string; readonly value: number }[]; readonly max?: number; readonly count: (value: number) => string; readonly empty: string }) {
  if (items.length === 0) return <p className="text-muted">{empty}</p>;
  const top = Math.max(1, max ?? Math.max(...items.map((item) => item.value)));
  return (
    <ul className="m-0 flex list-none flex-col gap-s3 p-0">
      {items.map((item) => (
        <li key={item.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-s3 gap-y-s1">
          <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
          <span className="font-semibold tabular-nums">{count(item.value)}</span>
          <span className="col-span-2 h-s2 overflow-hidden rounded-chip bg-sunk" aria-hidden="true">
            {/* No fill for zero; a small count still shows. */}
            {item.value > 0 && <span className="block h-full min-w-s1 rounded-chip bg-brand" style={{ width: `${String(Math.round((item.value / top) * 100))}%` }} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Label and value pairs, one per line, the value at the end. */
export function Facts({ items }: { readonly items: readonly { readonly id?: string; readonly label: string; readonly value: ReactNode }[] }) {
  return (
    <dl className="m-0 flex flex-col gap-s2 border-t border-line pt-s3">
      {items.map((item) => (
        <div key={item.id ?? item.label} className="flex justify-between gap-s3">
          <dt className="max-w-[50%] shrink-0 text-ink-2">{item.label}</dt>
          <dd className="m-0 min-w-0 text-right font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A table cell: its words, muted (nothing to show) or fixed-width (a phone number), kept on one line on a desk (`nowrap`, a name like "kiosk-f9"), and a quieter line under them. */
export interface Cell {
  readonly text: ReactNode;
  readonly tone?: 'muted' | 'figures';
  readonly nowrap?: boolean;
  readonly note?: string;
  readonly testId?: string;
}
const CELL = { muted: 'text-muted', figures: 'tabular-nums whitespace-nowrap' } as const;

function WholeWords({ text }: { readonly text: string }) {
  return text.split(' ').map((word, at) => (
    <Fragment key={at}>
      {at > 0 && ' '}
      <span className="whitespace-nowrap">{word}</span>
    </Fragment>
  ));
}

/**
 * Rows of a list under their column labels on a desk. On a phone the first
 * column is the row's title on its own line, and each other column says
 * where it goes (`phone`): `label` (a label and value line, the default),
 * `under` the title with no label (a status pill, a price), or at the `end`
 * of the row beside the title (its buttons). A column with no label (a row's
 * buttons) sits at the end unless it says otherwise, and an empty title takes
 * no line. In a boxed Section the list
 * draws no box of its own: plain rows between dividers that run to the box's
 * edges, their words lined up with the box's title.
 */
export function Table<Row>({ columns, rows, keyOf, rowTestId }: { readonly columns: readonly { readonly label: string; readonly cell: (row: Row) => Cell; readonly phone?: 'label' | 'under' | 'end' }[]; readonly rows: readonly Row[]; readonly keyOf: (row: Row) => string; readonly rowTestId?: string }) {
  const boxed = useInBox();
  const placeOf = (column: (typeof columns)[number], at: number) => (at === 0 ? 'title' : (column.phone ?? (column.label === '' ? 'end' : 'label')));
  const titleRows = 1 + columns.filter((column, at) => placeOf(column, at) === 'under').length;
  return (
    <div className={boxed ? '-mx-box' : 'overflow-hidden rounded-card border border-line bg-surface'}>
      <table className="w-full border-collapse text-left">
        <thead className="hidden desk:table-header-group">
          <tr className={cn('border-b border-line', !boxed && 'bg-sunk')}>
            {columns.map((column, at) => (
              <th key={column.label} scope="col" className={cn('h-s7 px-s4 text-caption font-semibold whitespace-nowrap text-muted', boxed && 'first:pl-box last:pr-box', placeOf(column, at) === 'end' && 'w-px text-right')}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={keyOf(row)} data-testid={rowTestId} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-s4 gap-y-s2 border-b border-line py-s4 last:border-b-0 desk:table-row desk:p-0', boxed ? 'px-box' : 'px-s4')}>
              {columns.map((column, at) => {
                const cell = column.cell(row);
                const place = placeOf(column, at);
                const words = typeof cell.text === 'string' ? <WholeWords text={cell.text} /> : cell.text;
                return (
                  <td
                    key={column.label}
                    data-label={place === 'label' ? column.label : undefined}
                    data-testid={cell.testId}
                    style={place === 'end' ? { gridRow: `1 / span ${String(titleRows)}` } : undefined}
                    className={cn(
                      place === 'title' && cell.text === '' ? 'hidden' : 'flex',
                      'min-w-0 desk:table-cell desk:px-s4 desk:py-s3 desk:align-middle',
                      boxed && 'desk:first:pl-box desk:last:pr-box',
                      place === 'title' && 'col-start-1 text-strong font-semibold',
                      place === 'under' && 'col-start-1',
                      place === 'end' && 'col-start-2 justify-end desk:w-px',
                      place === 'label' && 'col-span-2 gap-s3 before:w-cell-label before:shrink-0 before:whitespace-normal before:text-ink-2 before:content-[attr(data-label)] desk:before:content-none',
                      cell.tone !== undefined && CELL[cell.tone],
                      cell.nowrap === true && 'desk:whitespace-nowrap',
                    )}
                  >
                    {cell.note === undefined ? (
                      <span className="min-w-0">{words}</span>
                    ) : (
                      <span className="flex min-w-0 flex-col">
                        <span>{words}</span>
                        <span className="text-caption font-normal text-muted">
                          <WholeWords text={cell.note} />
                        </span>
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A list's word that nothing waits ("Nothing needs you right now."): a green tick in its tile beside the words, so all clear reads at a glance. */
export function AllClear({ words }: { readonly words: string }) {
  return (
    <p className="m-0 flex items-center gap-s3 text-strong font-semibold text-ink">
      <span className="flex size-control shrink-0 items-center justify-center rounded-control bg-ok-soft text-ok [&_svg]:size-[1.5rem]">
        <CheckCircle aria-hidden="true" weight="duotone" />
      </span>
      {words}
    </p>
  );
}

/** A short label as the kiosk's pill, on a soft ground: neutral, the brand's, ok (green), warn, or muted (nothing to say). */
export function Chip({ tone = 'neutral', children }: { readonly tone?: BadgeTone; readonly children: ReactNode }) {
  return <UiBadge tone={tone}>{children}</UiBadge>;
}

/**
 * What a form's answer will look like where it is used (F6): its label ("Customers see") and the value as that screen shows it ("RM3.50/50g"),
 * large, on a sunk ground, updated as the person types; `empty` stands in while what is typed makes no value yet.
 */
export function Preview({ label, value, empty, testId }: { readonly label: string; readonly value: string | null; readonly empty: string; readonly testId?: string }) {
  return (
    <div className="flex flex-col gap-s1 rounded-control bg-sunk px-s4 py-s3" role="status" data-testid={testId}>
      <span className="text-caption font-semibold text-ink-2">{label}</span>
      {value === null ? <span className="text-strong text-muted">{empty}</span> : <span className="font-figures text-heading font-bold tracking-tight tabular-nums">{value}</span>}
    </div>
  );
}

/**
 * A summary that opens: to its lines (terms on a voucher), or to more of a
 * form (`children`, open or shut by the page when it holds a problem).
 */
export function Disclosure(props: { readonly summary: string } & ({ readonly lines: readonly string[] } | { readonly open?: boolean; readonly onOpenChange?: (open: boolean) => void; readonly children: ReactNode })) {
  if ('lines' in props)
    return (
      <details className="group">
        <summary className="cursor-pointer font-semibold text-brand">{props.summary}</summary>
        <ul className="m-0 mt-s2 flex list-disc flex-col gap-s1 pl-s5 text-ink-2">
          {props.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
    );
  const { open, onOpenChange } = props;
  return (
    <details
      className="group/more border-t border-line"
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) onOpenChange?.(event.currentTarget.open);
      }}
    >
      <summary className="-mx-s2 mt-s2 flex h-control w-fit cursor-pointer list-none items-center gap-s2 rounded-control px-s2 font-semibold text-brand hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 16 16" className="size-s4 shrink-0 -rotate-90 group-open/more:rotate-0" aria-hidden="true">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {props.summary}
      </summary>
      <div className="flex flex-col gap-s4 pt-s3">{props.children}</div>
    </details>
  );
}

export type Status = 'live' | 'scheduled' | 'ended';
const STATUS = { live: 'bg-ok-soft text-ok', scheduled: 'bg-brand-soft text-brand', ended: 'bg-sunk text-muted' } as const satisfies Record<Status, string>;

/** Where something stands, as MIX's soft pill: a dot and the word. Live is ok, scheduled the brand, ended muted. */
export function StatusChip({ status, children }: { readonly status: Status; readonly children: string }) {
  return (
    <span className={`inline-flex h-s6 shrink-0 items-center gap-s2 rounded-chip px-s3 text-caption font-semibold whitespace-nowrap ${STATUS[status]}`}>
      <span className="size-s2 rounded-chip bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

/** One label of a LabelSheet: the QR's value, its label for a screen reader, and the words printed under it. */
export interface Label {
  readonly key: string;
  readonly value: string;
  readonly label: string;
  readonly title: string;
  readonly caption?: string;
}

/**
 * QR labels to cut out, five to a row, on paper only: on screen it shows
 * nothing, and while it is on the page printing prints it alone.
 */
export function LabelSheet({ labels, testId, qrTestId }: { readonly labels: readonly Label[]; readonly testId: string; readonly qrTestId: string }) {
  return createPortal(
    <div data-print-sheet="" data-testid={testId} className="hidden grid-cols-5 gap-s4 bg-surface text-ink print:grid">
      {labels.map((label) => (
        <figure key={label.key} className="flex break-inside-avoid flex-col items-center gap-s1 text-center text-caption">
          <QrCode value={label.value} label={label.label} testId={qrTestId} />
          <figcaption className="flex flex-col">
            <strong className="font-semibold">{label.title}</strong>
            {label.caption !== undefined && <span>{label.caption}</span>}
          </figcaption>
        </figure>
      ))}
    </div>,
    document.body,
  );
}

/**
 * A ticket: its value on a stub (big, tight numerals) beside its title
 * and terms. `ended` greys it and says why; `action` sits under the terms.
 */
export function TicketCard({
  label,
  value,
  unit,
  title,
  when,
  rules,
  details,
  ended,
  action,
  testId,
}: {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly title: string;
  readonly when: readonly string[];
  readonly rules: readonly string[];
  readonly details?: { readonly summary: string; readonly lines: readonly string[] };
  readonly ended?: string;
  readonly action?: ReactNode;
  readonly testId?: string;
}) {
  const level = useLevel();
  return (
    <article className="grid grid-cols-[7.5rem_minmax(0,1fr)] overflow-hidden rounded-card border border-line bg-surface" data-testid={testId} aria-label={label}>
      <div className={`flex flex-col items-center justify-center gap-s1 border-r border-dashed border-line-strong p-s3 text-center ${ended === undefined ? 'bg-brand-soft text-brand' : 'bg-sunk text-muted'}`} aria-hidden="true">
        <span className={`font-figures leading-none font-bold tracking-tight tabular-nums ${value.length > 3 ? 'text-heading' : 'text-title'}`}>{value}</span>
        <span className="text-caption font-semibold">{unit}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-s2 p-s4">
        <Heading level={level} className={`text-strong font-semibold ${ended === undefined ? 'text-ink' : 'text-ink-2'}`}>
          {title}
        </Heading>
        <p className="flex flex-wrap gap-x-s3 text-ink-2">
          {when.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
        <ul className="m-0 flex list-none flex-wrap gap-x-s3 gap-y-s1 p-0 text-caption text-muted">
          {rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
        {details !== undefined && <Disclosure summary={details.summary} lines={details.lines} />}
        {ended !== undefined && <p className="font-semibold text-muted">{ended}</p>}
        {action}
      </div>
    </article>
  );
}

/**
 * A screen's tabs (the kitchen's pages): one row that never wraps. On a
 * narrow screen it scrolls sideways, edge to edge, and the current tab is
 * scrolled into view.
 */
export function TabStrip<K extends string>({ label, tabs, current, onPick }: { readonly label: string; readonly tabs: readonly { readonly key: K; readonly label: string }[]; readonly current: K; readonly onPick: (key: K) => void }) {
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const frame = strip.current;
    const here = frame?.querySelector<HTMLElement>('[aria-current="page"]');
    if (frame == null || here == null) return;
    // Sideways only, so the page itself does not move: the current tab whole, with a little of the next one showing.
    const show = () => {
      const end = here.offsetLeft + here.offsetWidth;
      if (end > frame.scrollLeft + frame.clientWidth) frame.scrollLeft = end - frame.clientWidth + here.offsetWidth / 2;
    };
    show();
    // Again when the strip or its words change size: what floats over the page may take its room after the strip is drawn.
    const sized = new ResizeObserver(show);
    sized.observe(frame);
    if (frame.firstElementChild !== null) sized.observe(frame.firstElementChild);
    return () => {
      sized.disconnect();
    };
  }, [current]);
  return (
    <nav ref={strip} aria-label={label} className="-mr-strip-end -ml-s4 shrink-0 overflow-x-auto pr-strip-end pl-s4 [scrollbar-width:none] tablet:-mr-strip-end-tablet tablet:-ml-s6 tablet:pr-strip-end-tablet tablet:pl-s6 [&::-webkit-scrollbar]:hidden">
      <div className="flex w-max gap-s2">
        {tabs.map((tab) => (
          <Button
            key={tab.key}
            type="button"
            variant={tab.key === current ? 'secondary' : 'quiet'}
            aria-current={tab.key === current ? 'page' : undefined}
            onClick={() => {
              if (tab.key !== current) onPick(tab.key);
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>
    </nav>
  );
}

/**
 * A list of short rows to act on (the kitchen's open orders, the staff
 * home's needs-attention slot), the same look on a phone and a desk:
 * ActionRows, and NoteRows. The rows share one action column, as wide as the
 * widest action, so every row's button is as wide as the others and their
 * edges line up.
 */
export function ActionList({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  const boxed = useInBox();
  return (
    <ul aria-label={label} className={cn('m-0 grid list-none grid-cols-[minmax(0,1fr)_auto] p-0', boxed ? '-mx-box -mb-s4' : 'overflow-hidden rounded-card border border-line bg-surface')}>
      {children}
    </ul>
  );
}

/** An ActionList row's box: it spans the list and takes the list's two columns, so its action sits in the shared column. */
const actionRowBox = (boxed: boolean) => cn('col-span-full grid grid-cols-subgrid items-center gap-x-s4 border-b border-line last:border-b-0', boxed ? 'px-box py-s4' : 'px-s4 py-s3');
/** An ActionList row's action cell: each action fills the shared column, as a grid item stretches across its track. */
const actionCell = 'grid auto-cols-fr grid-flow-col items-center gap-s2';

const ACTION_ROW_COLUMNS = {
  figures: 'desk:grid-cols-[9rem_12rem_minmax(0,1fr)]',
  words: 'desk:grid-cols-[14rem_minmax(0,1fr)]',
} as const;

/**
 * One row of an ActionList: its name big and bold ("Buzzer 21"), a quiet
 * line ("Dine in · due 12:08"), its chips, and its action at the end. On a
 * phone the name, line and chips stack; on a desk they sit in aligned columns,
 * as `look` says the name reads: a figure, or a few words.
 */
export function ActionRow({ title, line, chips, action, testId, look = 'figures' }: { readonly title: string; readonly line: string; readonly chips?: ReactNode; readonly action?: ReactNode; readonly testId?: string; readonly look?: keyof typeof ACTION_ROW_COLUMNS }) {
  const boxed = useInBox();
  return (
    <li data-testid={testId} className={actionRowBox(boxed)}>
      <div className={cn('flex min-w-0 flex-col gap-s1 desk:grid desk:items-center desk:gap-x-s4', ACTION_ROW_COLUMNS[look])}>
        <span className="text-heading leading-tight font-bold tabular-nums">{title}</span>
        <span className="text-ink-2 tabular-nums">{line}</span>
        {chips !== undefined && <span className="flex flex-wrap items-center gap-s1">{chips}</span>}
      </div>
      {action !== undefined && <div className={actionCell}>{action}</div>}
    </li>
  );
}

/**
 * A row of an ActionList that is a sentence, not a count: "Could not read
 * Stock", in the warning ink across the name and line columns, never big and
 * bold like a figure, and its action in the shared column.
 */
export function NoteRow({ words, action, testId }: { readonly words: string; readonly action: ReactNode; readonly testId?: string }) {
  const boxed = useInBox();
  return (
    <li data-testid={testId} className={actionRowBox(boxed)}>
      <span className="min-w-0 font-semibold text-warn-ink">{words}</span>
      <div className={actionCell}>{action}</div>
    </li>
  );
}
