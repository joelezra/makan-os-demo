import { ChevronRight, Eye, EyeOff, Search } from './glyphs.tsx';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Choice } from './controls.tsx';
import { Heading } from './screen.tsx';
import { useLevel } from './scope.ts';
import { strings } from './strings.ts';
import { UiAvatar, initialsOf } from './ui/avatar.tsx';
import { UiBadge } from './ui/badge.tsx';
import { UiButton, type ButtonVariant } from './ui/button.tsx';
import { cn } from './ui/cn.ts';
import { UiDialog, UiDialogContent, UiDialogTrigger } from './ui/dialog.tsx';
import { UiInput } from './ui/input.tsx';
import { UiSelect, UiSelectContent, UiSelectItem, UiSelectTrigger, UiSelectValue } from './ui/select.tsx';
import { UiSheet, UiSheetContent } from './ui/sheet.tsx';
import { UiTable, UiTableBody, UiTableCell, UiTableHead, UiTableHeader, UiTableRow } from './ui/table.tsx';
import { ActionGlyph, type ActionIcon } from './icons.tsx';


const Across = createContext(false);

/**
 * The figures across the top: two to a line on a phone, all on one line from a desk's width.
 * `across` keeps three short figures (counts, with any "of" in their note) on one line on a phone too, each card a little tighter, so they read as a set.
 */
export function KpiRow({ across = false, children }: { readonly across?: boolean; readonly children: ReactNode }) {
  return (
    <Across.Provider value={across}>
      <div className={cn('grid desk:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] desk:gap-s4', across ? 'auto-cols-fr grid-flow-col gap-s2' : 'grid-cols-2 gap-s3 [&>*:last-child:nth-child(odd)]:col-span-2 desk:[&>*:last-child:nth-child(odd)]:col-span-1')}>{children}</div>
    </Across.Provider>
  );
}

/**
 * One figure: its label, the number as the kiosk writes one (black, tabular, set tight), and a line under it, kept even when empty so a poll never moves the row.
 * The number shrinks with its card (20cqi) below the figure size, so an amount like RM23.50 in Inter black (4.47 em) stays inside a phone's half-width card; a longer one (RM3.20/50g) shrinks at 12cqi.
 * A short number is also held to 7.5vw, so on a phone the card that spans the row's width shows it no bigger than its half-width neighbours do.
 * A count of three characters or fewer may grow to 36cqi, so it stays large in a third-width card.
 */
export function Kpi({ label, value, note, testId, noteTestId }: { readonly label: string; readonly value: string; readonly note?: ReactNode; readonly testId?: string; readonly noteTestId?: string }) {
  const across = useContext(Across);
  const size = value.length > 7 ? 'text-[length:min(var(--text-figure),12cqi)]' : value.length > 3 ? 'text-[length:min(var(--text-figure),20cqi,7.5vw)]' : 'text-[length:min(var(--text-figure),36cqi,7.5vw)]';
  return (
    <div data-glass="" className={cn('@container flex min-w-0 flex-col gap-s2 rounded-card border border-line bg-glass shadow-panel desk:p-s5', across ? 'p-s3' : 'p-s4')}>
      <p className="text-caption font-semibold text-ink-2">{label}</p>
      <p className={cn('font-figures leading-none font-black tracking-tight tabular-nums', size)} data-testid={testId}>
        {value}
      </p>
      <p className="min-h-[1lh] text-caption text-muted" data-testid={note === undefined ? undefined : noteTestId}>
        {note}
      </p>
    </div>
  );
}

/** Above a list: what narrows it, and at the end (`end`) a count or an action. Wraps on a phone. */
export function Toolbar({ children, end }: { readonly children: ReactNode; readonly end?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-s3">
      {children}
      {end !== undefined && <div className="ml-auto flex items-center gap-s3 text-ink-2">{end}</div>}
    </div>
  );
}

/** A search box that narrows what is shown as the person types; its label is its placeholder and its name. */
export function SearchField({ label, value, onValue }: { readonly label: string; readonly value: string; readonly onValue: (value: string) => void }) {
  return (
    <div className="relative w-full tablet:w-auto tablet:min-w-[22rem]">
      <Search aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-s3 my-auto size-icon text-muted" />
      <UiInput
        type="search"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        spellCheck={false}
        className="w-full pl-s7"
        value={value}
        onChange={(event) => {
          onValue(event.target.value);
        }}
      />
    </div>
  );
}

/**
 * One of a few values to narrow a list by. In a toolbar its label is for a
 * screen reader (the shown value says what it is); `labelled` shows it above,
 * as in a FilterSheet.
 */
export function FilterSelect<V extends string>({ label, value, onValue, options, labelled = false }: { readonly label: string; readonly value: V; readonly onValue: (value: V) => void; readonly options: readonly Choice<V>[]; readonly labelled?: boolean }) {
  const id = useId();
  const select = (
    <UiSelect
      value={value}
      onValueChange={(next) => {
        onValue(next as V);
      }}
    >
      <UiSelectTrigger id={id} {...(!labelled && { 'aria-label': label })} className={labelled ? 'w-full' : 'min-w-[11rem] flex-1 tablet:flex-none'}>
        <UiSelectValue />
      </UiSelectTrigger>
      <UiSelectContent>
        {options.map((option) => (
          <UiSelectItem key={option.value} value={option.value}>
            {option.label}
          </UiSelectItem>
        ))}
      </UiSelectContent>
    </UiSelect>
  );
  if (!labelled) return select;
  return (
    <div className="flex flex-col gap-s2">
      <label className="text-body font-semibold text-ink" htmlFor={id}>
        {label}
      </label>
      {select}
    </div>
  );
}

/** A filter not built yet, in a FilterSheet: its label, a control that cannot be used, and "Soon". */
export function SoonFilter({ label, lead }: { readonly label: string; readonly lead: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-s2" aria-disabled="true">
      <div className="flex items-center justify-between gap-s3">
        <label className="text-body font-semibold text-ink-2" htmlFor={id}>
          {label}
        </label>
        <UiBadge tone="soon">{strings.shell.soon}</UiBadge>
      </div>
      <UiInput id={id} disabled value="" placeholder={lead} readOnly className="w-full" />
    </div>
  );
}

/**
 * A button that opens the filters of a list in a sheet from the right, with
 * how many are on beside its label; the sheet ends with clearing them and
 * closing it to see the list (`done`).
 */
export function FilterSheet({ label, active, done, clear, onClear, children }: { readonly label: string; readonly active: number; readonly done: string; readonly clear: string; readonly onClear: () => void; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <UiButton
        variant="secondary"
        aria-label={active > 0 ? `${label}, ${String(active)}` : label}
        onClick={() => {
          setOpen(true);
        }}
      >
        <ActionGlyph icon="filter" />
        {label}
        {active > 0 && <UiBadge tone="brand">{active}</UiBadge>}
      </UiButton>
      <UiSheet open={open} onOpenChange={setOpen}>
        <UiSheetContent title={<span className="text-heading font-bold">{label}</span>} closeLabel={strings.shell.close}>
          <div className="flex flex-col gap-s5 px-s5 py-s5">{children}</div>
          <div className="sticky bottom-0 mt-auto flex flex-wrap justify-end gap-s3 border-t border-line bg-surface px-s5 py-s4">
            <UiButton variant="quiet" disabled={active === 0} onClick={onClear}>
              {clear}
            </UiButton>
            <UiButton
              onClick={() => {
                setOpen(false);
              }}
            >
              {done}
            </UiButton>
          </div>
        </UiSheetContent>
      </UiSheet>
    </>
  );
}

/** A person in a list: their initials, their name, and a quieter line under it (a masked phone). `muted` for someone with nothing left to name them by. */
export function Person({ name, sub, muted = false, large = false }: { readonly name: string; readonly sub?: string; readonly muted?: boolean; readonly large?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-s3">
      <UiAvatar initials={muted ? '' : initialsOf(name)} size={large ? 'large' : 'default'} />
      <span className="flex min-w-0 flex-col">
        <span className={cn('truncate font-semibold', large && 'text-heading font-bold', muted ? 'text-muted' : 'text-ink')}>{name}</span>
        {sub !== undefined && <span className={cn('truncate text-muted tabular-nums', large ? 'text-body' : 'text-caption')}>{sub}</span>}
      </span>
    </span>
  );
}

/**
 * A value shown masked until asked (a member's phone, for a manager): the
 * masked value and a small eye button; the page asks the cloud on `onShow`
 * and hands the answer back as `value`, then the value shows in bold with an
 * eye-off that hides it again (`onHide`, the page's own state). A fixed
 * width, so showing the value moves no column, and the value keeps a set
 * width too, so the eye stays where it was. `failed` keeps the masked
 * value and says so under it; the eye asks again. `layout: 'fact'` is for a
 * value at the end of a Facts row: right-aligned, no fixed width, and the eye
 * wraps under the value where the row is too narrow for both (a phone at 360 px).
 */
export function MaskedValue({ masked, value, busy = false, failed, showLabel, hideLabel, onShow, onHide, layout = 'cell' }: {
  readonly masked: string;
  /** The full value, while shown; null while masked. */
  readonly value: string | null;
  readonly busy?: boolean;
  /** What to say under the masked value when the last ask failed. */
  readonly failed?: string | undefined;
  readonly showLabel: string;
  readonly hideLabel: string;
  readonly onShow: () => void;
  readonly onHide: () => void;
  /** `cell` (a list's column, a fixed width) or `fact` (the end of a Facts row). */
  readonly layout?: 'cell' | 'fact';
}) {
  const shown = value !== null;
  const Drawn = shown ? EyeOff : Eye;
  const fact = layout === 'fact';
  return (
    <span className={cn('inline-flex max-w-full flex-col', fact ? 'items-end' : 'w-cell-masked')}>
      <span className={cn('flex min-w-0 items-center gap-s2', fact && 'flex-wrap justify-end')}>
        <span className={cn('text-ink tabular-nums', fact ? 'whitespace-nowrap' : 'min-w-masked-text truncate', shown && 'font-bold')}>{value ?? masked}</span>
        <button
          type="button"
          aria-label={shown ? hideLabel : showLabel}
          aria-pressed={shown}
          aria-busy={busy || undefined}
          disabled={busy}
          className="inline-flex size-s6 shrink-0 cursor-pointer items-center justify-center rounded-control border border-line bg-surface text-ink-2 hover:bg-ground focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-60 [&>svg]:size-s4"
          onClick={shown ? onHide : onShow}
        >
          <Drawn aria-hidden="true" />
        </button>
      </span>
      {failed !== undefined && <span className="text-caption text-warn-ink">{failed}</span>}
    </span>
  );
}

/** A value with a quiet note under it, in a list's cell: a date and where it was. In a `wrap` column the note wraps. */
export function Noted({ value, note }: { readonly value: string; readonly note: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="text-ink tabular-nums">{value}</span>
      <span className="text-caption text-muted">{note}</span>
    </span>
  );
}

export interface Column<Row> {
  readonly label: string;
  readonly cell: (row: Row) => ReactNode;
  /** On a desk a cell keeps to one line unless `wrap`: then long text (a place's name) wraps within a set width. */
  readonly wrap?: boolean;
  /** On a phone the cell takes the whole line, not half of it: a value with its own control (MaskedValue) that would be cut in half a line, or one that would wrap mid-word (a tag). */
  readonly whole?: boolean;
  /**
   * In a list whose phone layout is `lines`, where the cell sits on the row's line: `under` the first column
   * (indented past a Person's initials, so it reads as the name's second line), or at the `end` of the first
   * column's line. A column with neither is left to the record's sheet on a phone.
   */
  readonly line?: 'under' | 'end';
}

/**
 * A list of records under quiet column labels; on a phone each row is a
 * card, the first column on top and the rest as label and value pairs.
 * With `open`, the first column is the row's button (a tap anywhere on the
 * row opens it too) and `selected` marks the open one the kiosk's way.
 * On a desk the first column is wide enough for a name and the line under
 * it, and a list wider than the page scrolls sideways inside its frame, the
 * first column pinned at the left. A table lays out by its cells' content,
 * never their min-width, so the widths are held by the content's wrappers.
 * `phone="lines"` (a list with `open`, whose sheet holds the rest) makes a
 * phone's row one compact line, not a card: the first column, the columns
 * that say where they sit (`line`), and a chevron; a desk is the same table.
 */
export function RecordTable<Row>({
  columns,
  rows,
  keyOf,
  open,
  selected,
  foot,
  phone = 'cards',
}: {
  readonly columns: readonly [Column<Row>, ...Column<Row>[]];
  /** A totals row under the rows, a cell per column. */
  readonly foot?: readonly ReactNode[];
  readonly rows: readonly Row[];
  readonly keyOf: (row: Row) => string;
  readonly open?: { readonly label: (row: Row) => string; readonly onOpen: (row: Row) => void };
  readonly selected?: string | null;
  /** How a phone lays a row out: a card of label and value pairs, or one compact line (see `Column.line`). */
  readonly phone?: 'cards' | 'lines';
}) {
  const [first, ...rest] = columns;
  const lines = phone === 'lines';
  const frame = useRef<HTMLDivElement>(null);
  const more = useMoreToTheRight(frame);
  return (
    <div ref={frame} className="relative overflow-hidden rounded-card border border-line bg-surface">
      {more && <div aria-hidden="true" data-testid="more-columns" className="pointer-events-none absolute inset-y-0 right-0 z-2 w-s7 bg-linear-to-l from-ink/10 to-transparent" />}
      <UiTable>
        <UiTableHeader className="hidden bg-sunk desk:table-header-group">
          <UiTableRow>
            {columns.map((column, at) => (
              <UiTableHead key={column.label} className={cn('h-s7 px-s4', at === 0 && 'sticky left-0 z-1 bg-sunk')}>
                {column.label}
              </UiTableHead>
            ))}
          </UiTableRow>
        </UiTableHeader>
        <UiTableBody>
          {rows.map((row) => {
            const key = keyOf(row);
            const isOpen = selected === key;
            return (
              <UiTableRow
                key={key}
                data-state={isOpen ? 'selected' : undefined}
                className={cn(
                  lines ? 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-s3 gap-y-s1 bg-surface px-s4 py-s3 desk:table-row desk:p-0' : 'grid grid-cols-2 gap-x-s4 gap-y-s3 bg-surface p-s4 desk:table-row desk:p-0',
                  open !== undefined && 'cursor-pointer hover:bg-ground',
                  'data-[state=selected]:bg-brand-soft data-[state=selected]:shadow-selected',
                )}
                onClick={
                  open === undefined
                    ? undefined
                    : (event) => {
                        if ((event.target as HTMLElement).closest('button, a') === null) open.onOpen(row);
                      }
                }
              >
                <UiTableCell className={cn(lines ? 'col-start-1 row-start-1 min-w-0' : 'col-span-2', 'desk:sticky desk:left-0 desk:z-1 desk:bg-inherit desk:px-s4 desk:py-s3')}>
                  <span className="block desk:min-w-cell-name">
                    {open === undefined ? (
                      first.cell(row)
                    ) : (
                      <button
                        type="button"
                        aria-label={open.label(row)}
                        aria-expanded={isOpen}
                        className="-m-s1 flex max-w-full cursor-pointer *:min-w-0 rounded-control p-s1 text-left focus-visible:outline-2 focus-visible:outline-brand"
                        onClick={() => {
                          open.onOpen(row);
                        }}
                      >
                        {first.cell(row)}
                      </button>
                    )}
                  </span>
                </UiTableCell>
                {rest.map((column) => (
                  <UiTableCell
                    key={column.label}
                    className={cn(
                      'min-w-0 flex-col gap-s1 desk:table-cell desk:px-s4 desk:py-s3',
                      column.wrap !== true && 'desk:whitespace-nowrap',
                      !lines && 'flex',
                      !lines && column.whole === true && 'col-span-2 desk:col-span-1',
                      lines && (column.line === undefined ? 'hidden' : 'flex'),
                      lines && column.line === 'under' && 'col-start-1 row-start-2 pl-[calc(var(--spacing-s6)+var(--spacing-s3))] desk:pl-s4',
                      lines && column.line === 'end' && 'col-start-2 row-start-1 whitespace-nowrap',
                    )}
                  >
                    <span className={cn('text-caption text-muted desk:hidden', lines && 'hidden')} aria-hidden="true">
                      {column.label}
                    </span>
                    <span className={cn('flex min-w-0 flex-wrap items-center gap-s1', column.wrap === true ? 'desk:w-cell-wrap' : 'desk:flex-nowrap')}>{column.cell(row)}</span>
                  </UiTableCell>
                ))}
                {lines && (
                  <td aria-hidden="true" className="col-start-3 row-span-2 row-start-1 text-muted desk:hidden [&>svg]:size-icon">
                    <ChevronRight />
                  </td>
                )}
              </UiTableRow>
            );
          })}
        </UiTableBody>
        {foot !== undefined && (
          <tfoot className="border-t border-line-strong bg-sunk font-semibold">
            <tr className="grid grid-cols-2 gap-x-s4 gap-y-s3 p-s4 desk:table-row desk:p-0">
              {foot.map((cell, at) => (
                <td key={at} className={cn('min-w-0 flex-col gap-s1 desk:table-cell desk:px-s4 desk:py-s3 desk:whitespace-nowrap', cell === '' || cell === null || cell === undefined ? 'hidden' : 'flex', at === 0 && 'col-span-2')}>
                  {at > 0 && (
                    <span className="text-caption font-normal text-muted desk:hidden" aria-hidden="true">
                      {columns[at]?.label}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-wrap items-center gap-s1">{cell}</span>
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </UiTable>
    </div>
  );
}

function useMoreToTheRight(frame: { readonly current: HTMLDivElement | null }): boolean {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const scroller = frame.current?.querySelector<HTMLElement>('[data-slot="table-container"]');
    if (scroller == null) return;
    const measure = () => {
      setMore(scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(scroller);
    const table = scroller.firstElementChild;
    if (table !== null) resized.observe(table);
    scroller.addEventListener('scroll', measure, { passive: true });
    return () => {
      resized.disconnect();
      scroller.removeEventListener('scroll', measure);
    };
  }, [frame]);
  return more;
}

/** A record's details, in a sheet from the right: `title` at its head (a Person), sections under it. */
export function DetailSheet({ open, onClose, title, children }: { readonly open: boolean; readonly onClose: () => void; readonly title: ReactNode; readonly children: ReactNode }) {
  return (
    <UiSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <UiSheetContent title={typeof title === 'string' ? <span className="text-heading font-bold">{title}</span> : title} closeLabel={strings.shell.close}>
        {children}
      </UiSheetContent>
    </UiSheet>
  );
}

/** A part of a sheet: its heading, and what is in it. */
export function DetailSection({ title, aside, testId, children }: { readonly title: string; readonly aside?: ReactNode; readonly testId?: string; readonly children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-s3 border-b border-line px-s5 py-s5 last:border-b-0" data-testid={testId}>
      <div className="flex items-center justify-between gap-s3">
        <Heading level={useLevel()} id={id} className="text-strong font-semibold">
          {title}
        </Heading>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A sheet's one block (a form): padded as a section, no heading of its own (the sheet's title names it). */
export function SheetBody({ children }: { readonly children: ReactNode }) {
  return <div className="flex flex-col gap-s4 px-s5 py-s5">{children}</div>;
}

/** Label and value pairs, two to a line on a wide sheet. */
export function DetailFacts({ items }: { readonly items: readonly { readonly label: string; readonly value: ReactNode; /** On a phone the fact takes the whole line, as a list's `whole` column does: a value with its own control (MaskedValue) that half a line would not hold. */ readonly whole?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-s4 gap-y-s4">
      {items.map((item) => (
        <div key={item.label} className={cn('flex min-w-0 flex-col gap-s1', item.whole === true && 'col-span-2 desk:col-span-1')}>
          <dt className="text-caption text-muted">{item.label}</dt>
          <dd className="min-w-0 font-medium [overflow-wrap:anywhere]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Where something will be, not built yet: its name, "Soon", and a line on what it will hold. */
export function Soon({ title, lead }: { readonly title: string; readonly lead: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-s2 rounded-card border border-dashed border-line-strong p-s4" aria-disabled="true">
      <div className="flex items-center justify-between gap-s3">
        <Heading level={useLevel()} id={id} className="font-semibold text-ink-2">
          {title}
        </Heading>
        <UiBadge tone="soon">{strings.shell.soon}</UiBadge>
      </div>
      <p className="text-caption text-muted">{lead}</p>
    </section>
  );
}

/** The parts of a record's sheet not built yet, each a Soon, at the sheet's foot. */
export function DetailSoon({ items }: { readonly items: readonly { readonly title: string; readonly lead: string }[] }) {
  return (
    <div className="flex flex-col gap-s3 px-s5 py-s5">
      {items.map((item) => (
        <Soon key={item.title} title={item.title} lead={item.lead} />
      ))}
    </div>
  );
}

/** A button that opens a dialog over the page: a form, or a code to show. The dialog's title names it. */
export function ActionDialog({
  label,
  icon,
  variant = 'primary',
  title,
  description,
  children,
}: {
  readonly label: string;
  readonly icon?: ActionIcon;
  readonly variant?: ButtonVariant;
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}) {
  return (
    <UiDialog>
      <UiDialogTrigger asChild>
        <UiButton variant={variant}>
          {icon !== undefined && <ActionGlyph icon={icon} />}
          {label}
        </UiButton>
      </UiDialogTrigger>
      <UiDialogContent title={title} {...(description !== undefined && { description })} closeLabel={strings.shell.close}>
        {children}
      </UiDialogContent>
    </UiDialog>
  );
}
