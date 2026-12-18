import { useState, type CSSProperties } from 'react';
import { Heading } from './screen.tsx';
import { useLevel } from './scope.ts';

const series = (at: number): CSSProperties => ({ backgroundColor: `var(--series-${String((at % 6) + 1)})` });

/** The colour of the `at`th part, as a small square beside its name. */
export function Swatch({ at }: { readonly at: number }) {
  return <span className="inline-block size-s3 shrink-0 rounded-chip" style={series(at)} aria-hidden="true" />;
}

/** A rate from 0 to 1 as a short bar and its percentage, written by `percent`. */
export function RateBar({ rate, percent }: { readonly rate: number; readonly percent: string }) {
  return (
    <span className="flex min-w-[8rem] items-center gap-s2">
      <span className="h-s2 flex-1 overflow-hidden rounded-chip bg-sunk [tfoot_&]:bg-line" aria-hidden="true">
        <span className="block h-full rounded-chip bg-ink-2" style={{ width: `${String(Math.round(Math.min(1, Math.max(0, rate)) * 100))}%` }} />
      </span>
      <span className="w-s7 text-right tabular-nums">{percent}</span>
    </span>
  );
}

export interface SplitBar {
  readonly label: string;
  /** Each part's count, in the legend's order. */
  readonly parts: readonly number[];
}

/**
 * Bars of 100%, one per measure (given, used), each split by part with its
 * count and share; a bar with nothing in it says `empty`. The legend names
 * the parts once, under the bars.
 */
export function SplitBars({ title, bars, legend, count, percent, empty }: { readonly title: string; readonly bars: readonly SplitBar[]; readonly legend: readonly string[]; readonly count: (value: number) => string; readonly percent: (part: number, whole: number) => string; readonly empty: string }) {
  return (
    <section className="flex flex-col gap-s4 rounded-card border border-line bg-surface p-s5" aria-label={title}>
      <Heading level={useLevel()} className="text-heading font-semibold">
        {title}
      </Heading>
      {bars.map((bar) => {
        const total = bar.parts.reduce((sum, part) => sum + part, 0);
        return (
          <div key={bar.label} className="flex flex-col gap-s2">
            <p className="flex justify-between gap-s3 font-semibold">
              <span>{bar.label}</span>
              <span className="tabular-nums">{count(total)}</span>
            </p>
            {total === 0 ? (
              <p className="text-muted">{empty}</p>
            ) : (
              <>
                <span className="flex h-s6 overflow-hidden rounded-control bg-sunk" aria-hidden="true">
                  {bar.parts.map((part, at) =>
                    part === 0 ? null : (
                      <span key={legend[at] ?? at} className={`@container flex h-full items-center overflow-hidden border-r-2 border-surface px-s2 text-caption font-semibold whitespace-nowrap tabular-nums last:border-r-0 ${at % 6 === 0 || at % 6 === 2 ? 'text-on-brand' : 'text-ink'}`} style={{ ...series(at), width: `${String((part / total) * 100)}%` }}>
                        <span className="hidden @min-[4.5rem]:inline">{`${count(part)} · ${percent(part, total)}`}</span>
                        <span className="hidden @min-[1.5rem]:inline @min-[4.5rem]:hidden">{count(part)}</span>
                      </span>
                    ),
                  )}
                </span>
                <ul className="flex flex-wrap gap-x-s4 gap-y-s1 text-caption text-ink-2">
                  {bar.parts.map((part, at) =>
                    part === 0 ? null : (
                      <li key={legend[at] ?? at} className="flex items-center gap-s1">
                        <Swatch at={at} />
                        <span>
                          {legend[at]}: <strong className="text-ink">{count(part)}</strong> ({percent(part, total)})
                        </span>
                      </li>
                    ),
                  )}
                </ul>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** A level's colour on a LevelStrip: green when all is well, yellow when it is under pressure, amber when it is critical (the ok, level-mid and late tokens). */
export type LevelTone = 'ok' | 'warn' | 'late';
const LEVEL = { ok: 'bg-ok', warn: 'bg-level-mid', late: 'bg-late' } as const satisfies Record<LevelTone, string>;

/** A part of a LevelStrip: from and to as shares of the span (0 to 1), its level, and its words for a screen reader and a hover ("12:05 to 12:40, under pressure"). */
export interface LevelPart {
  readonly from: number;
  readonly to: number;
  readonly tone: LevelTone;
  readonly label: string;
}

/**
 * A time on a LevelStrip's scale: where it falls as a share of the span (0
 * to 1) and its words ("12:00"). A `minor` tick writes its words only on a
 * desk, so a phone's narrow bar keeps its labels apart; every tick draws its
 * mark.
 */
export interface LevelTick {
  readonly at: number;
  readonly label: string;
  readonly minor: boolean;
}

/**
 * A span of time as one bar coloured by level (a kitchen's day: green,
 * yellow, red), with a scale of times under it (`ticks`, the first and the
 * last at its ends) and a legend of the levels. `label` names the bar for a
 * screen reader; an empty span says `empty`.
 */
export function LevelStrip({ label, parts, ticks, legend, empty }: { readonly label: string; readonly parts: readonly LevelPart[]; readonly ticks: readonly LevelTick[]; readonly legend: readonly { readonly tone: LevelTone; readonly label: string }[]; readonly empty: string }) {
  const share = (value: number) => Math.min(1, Math.max(0, value));
  return (
    <div className="flex flex-col gap-s2">
      {parts.length === 0 ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <div className="flex flex-col gap-s1">
          <span role="img" aria-label={[label, ...parts.map((part) => part.label)].join('. ')} className="relative block h-s6 overflow-hidden rounded-control bg-sunk">
            {parts.map((part) => (
              <span key={`${String(part.from)} ${part.tone}`} title={part.label} className={`absolute inset-y-0 ${LEVEL[part.tone]}`} style={{ left: `${String(share(part.from) * 100)}%`, width: `${String(Math.max(0, share(part.to) - share(part.from)) * 100)}%` }} />
            ))}
          </span>
          <span aria-hidden="true" className="relative block h-s6 text-caption text-ink-2 tabular-nums">
            {ticks.map((tick, nth) => {
              const edge = nth === 0 ? 'translate-x-0' : nth === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2';
              return (
                <span key={tick.at} className={`absolute top-0 flex flex-col ${nth === 0 ? 'items-start' : nth === ticks.length - 1 ? 'items-end' : 'items-center'} ${edge}`} style={{ left: `${String(share(tick.at) * 100)}%` }}>
                  <span className="block h-s1 w-px bg-line-strong" />
                  <span className={tick.minor ? 'hidden whitespace-nowrap desk:inline' : 'whitespace-nowrap'}>{tick.label}</span>
                </span>
              );
            })}
          </span>
        </div>
      )}
      <ul className="flex flex-wrap gap-x-s4 gap-y-s1 text-caption text-ink-2">
        {legend.map((level) => (
          <li key={level.tone} className="flex items-center gap-s1">
            <span className={`inline-block size-s3 shrink-0 rounded-chip ${LEVEL[level.tone]}`} aria-hidden="true" />
            <span>{level.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A heat map square's colour: a level's (LevelTone), or `none` when there was nothing in it (the sunk ground). */
export type HeatTone = LevelTone | 'none';
const HEAT = { ...LEVEL, none: 'bg-sunk' } as const satisfies Record<HeatTone, string>;

/** A square of a HeatMap: its colour, and its words, read out and shown when it is tapped ("Thu 19 Nov, 12:15 to 12:30: 8 orders in, 2 late"). */
export interface HeatCell {
  readonly tone: HeatTone;
  readonly label: string;
}

/** A line of a HeatMap (a business day): its name at the start ("Thu 19 Nov") and a square per column. */
export interface HeatRow {
  readonly label: string;
  readonly cells: readonly HeatCell[];
}

/**
 * Lines of coloured squares under their columns (business days across
 * 15-minute slots of service): a table for a screen reader, each square a
 * button that writes its words under the map. `columns` name each column;
 * those with `mark` write their name over it ("12:00"). A map wider than
 * the screen scrolls sideways, the lines' names pinned at the left.
 */
export function HeatMap({ label, columns, rows, legend, hint }: { readonly label: string; readonly columns: readonly { readonly label: string; readonly mark: boolean }[]; readonly rows: readonly HeatRow[]; readonly legend: readonly { readonly tone: HeatTone; readonly label: string }[]; readonly hint: string }) {
  const [picked, setPicked] = useState<{ readonly row: number; readonly column: number } | null>(null);
  const shown = picked === null ? undefined : rows[picked.row]?.cells[picked.column];
  const grid: CSSProperties = { gridTemplateColumns: `max-content repeat(${String(columns.length)}, minmax(var(--spacing-heat), 1fr))` };
  return (
    <div className="flex flex-col gap-s3">
      <div className="overflow-x-auto pb-s1">
        <div role="table" aria-label={label} className="grid w-full gap-heat-gap" style={grid}>
          <div role="row" className="contents">
            <span role="columnheader" />
            {columns.map((column, at) => (
              <span key={column.label} role="columnheader" aria-label={column.label} className="relative h-s5">
                {column.mark && (
                  <span aria-hidden="true" className={`absolute bottom-s1 text-caption whitespace-nowrap text-muted tabular-nums ${at >= columns.length - 2 ? 'right-0' : 'left-0'}`}>
                    {column.label}
                  </span>
                )}
              </span>
            ))}
          </div>
          {rows.map((row, line) => (
            <div key={row.label} role="row" className="contents">
              <span role="rowheader" className="sticky left-0 z-1 flex items-center bg-surface pr-s3 text-caption font-semibold whitespace-nowrap text-ink-2 tabular-nums">
                {row.label}
              </span>
              {row.cells.map((cell, column) => {
                const here = picked?.row === line && picked.column === column;
                return (
                  <span key={columns[column]?.label ?? column} role="cell" className="flex">
                    <button
                      type="button"
                      aria-label={cell.label}
                      aria-pressed={here}
                      tabIndex={cell.tone === 'none' ? -1 : undefined}
                      className={`aspect-square w-full cursor-pointer rounded-heat ${HEAT[cell.tone]} hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-ink`}
                      onClick={() => {
                        setPicked(here ? null : { row: line, column });
                      }}
                    />
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p role="status" className={shown === undefined ? 'text-muted' : 'font-semibold text-ink'}>
        {shown?.label ?? hint}
      </p>
      <ul className="flex flex-wrap gap-x-s4 gap-y-s1 text-caption text-ink-2">
        {legend.map((tone) => (
          <li key={tone.tone} className="flex items-center gap-s1">
            <span className={`inline-block size-s3 shrink-0 rounded-heat ${HEAT[tone.tone]}`} aria-hidden="true" />
            <span>{tone.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
