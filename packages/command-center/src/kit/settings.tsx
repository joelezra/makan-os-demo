import { useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import type { MediaSize } from '@makan/contracts/client';
import { Button, FieldError, FilePick, useOwnedError, type Problem } from './controls.tsx';
import type { MarketFormat } from './market.ts';
import { Level } from './scope.ts';
import { Heading } from './screen.tsx';
import { strings } from './strings.ts';
import { inputBox } from './ui/input.tsx';

const LABEL = 'text-body font-semibold text-ink';
const HINT = 'max-w-[65ch] text-caption text-wrap text-muted';

const SCRIM = '0 0 0 999px var(--overlay-light)';

/**
 * One part of a long settings form that answers one question (docs/design
 * 2026-12-15-ui-rules, F1): on a desk its title and the sentence on what it
 * decides sit on the left and its fields on the right, so a person scans the
 * left edge to find a part; on a phone the words sit above the fields.
 */
export function SettingsSection({ title, lead, testId, children }: { readonly title: string; readonly lead: string; readonly testId?: string; readonly children: ReactNode }) {
  const id = useId();
  const level = useContext(Level);
  return (
    <section aria-labelledby={id} data-testid={testId} className="grid grid-cols-1 gap-s4 border-t border-line pt-s6 first:border-t-0 first:pt-0 desk:grid-cols-[14rem_minmax(0,1fr)] desk:gap-s6">
      <div className="flex flex-col gap-s1">
        <Heading level={level} id={id} className="text-strong font-semibold text-ink">
          {title}
        </Heading>
        <p className={HINT}>{lead}</p>
      </div>
      <Level.Provider value={level === 2 ? 3 : 4}>
        <div className="flex min-w-0 flex-col gap-s5">{children}</div>
      </Level.Provider>
    </section>
  );
}

interface TypedFieldProps {
  readonly label: string;
  readonly optionalLabel?: string;
  readonly hint?: string | undefined;
  readonly error?: Problem | undefined;
  readonly value: string;
  readonly onChange: (typed: string) => void;
  readonly testId?: string;
  readonly anchor?: string;
}

function FieldWords({ id, label, optionalLabel, hint }: { readonly id: string; readonly label: string; readonly optionalLabel: string | undefined; readonly hint: string | undefined }) {
  return (
    <>
      <label className={LABEL} htmlFor={id}>
        {label}
        {optionalLabel !== undefined && <span className="font-normal text-muted">{strings.common.optional(optionalLabel)}</span>}
      </label>
      {hint !== undefined && (
        <p className={HINT} id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </>
  );
}

const BOX = `${inputBox} flex h-control items-center gap-s2 focus-within:border-brand focus-within:outline-2 focus-within:outline-brand has-aria-invalid:border-late-ink`;
const BARE = 'h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-field text-ink tabular-nums outline-none placeholder:text-muted';

/**
 * An amount of money (F2): the market's currency symbol before the box, and
 * after it what the amount is per (`per`, "/50g" or "a bowl") as the
 * customer reads it. The page parses what was typed with its market format
 * (`parseMoney`) when it saves.
 */
export function MoneyField({ label, optionalLabel, hint, error: problemIn, value, onChange, format, per, testId, anchor }: TypedFieldProps & { readonly format: MarketFormat; readonly per?: string }) {
  const made = useId();
  const id = anchor ?? made;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const describedBy = [hint !== undefined && `${id}-hint`, error !== undefined && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-s2" data-testid={testId}>
      <FieldWords id={id} label={label} optionalLabel={optionalLabel} hint={hint} />
      <div className={`${BOX} w-full max-w-[14rem]`}>
        <span className="font-semibold text-muted" aria-hidden="true">
          {format.facts.currency.symbol}
        </span>
        <input
          id={id}
          className={BARE}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            dismiss();
            onChange(event.target.value);
          }}
        />
        {per !== undefined && (
          <span className="whitespace-nowrap text-muted" aria-hidden="true">
            {per}
          </span>
        )}
      </div>
      {error !== undefined && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

/** A whole number with its unit beside the box ("minutes", "picks") and a step down and up (F2); the steps stay inside `min` and `max`. */
export function NumberField({
  label,
  optionalLabel,
  hint,
  error: problemIn,
  value,
  onChange,
  unit,
  min,
  max,
  step = 1,
  testId,
  anchor,
}: TypedFieldProps & {
  readonly unit?: string;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
}) {
  const made = useId();
  const id = anchor ?? made;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const describedBy = [hint !== undefined && `${id}-hint`, error !== undefined && `${id}-error`].filter(Boolean).join(' ') || undefined;
  const now = Number.parseInt(value.trim(), 10);
  const go = (by: number) => {
    const from = Number.isNaN(now) ? min : now;
    dismiss();
    onChange(String(Math.min(max, Math.max(min, from + by))));
  };
  const stepper =
    'flex size-control shrink-0 cursor-pointer items-center justify-center rounded-control text-strong font-semibold text-ink transition-[background-color,scale] duration-150 hover:bg-sunk motion-safe:active:scale-[0.94] disabled:cursor-default disabled:opacity-40';
  return (
    <div className="flex flex-col gap-s2" data-testid={testId}>
      <FieldWords id={id} label={label} optionalLabel={optionalLabel} hint={hint} />
      <div className="flex items-center gap-s3">
        <div className={`${BOX} w-[9.5rem] px-0`}>
          <button
            type="button"
            className={stepper}
            aria-label={strings.common.stepDown(label)}
            disabled={!Number.isNaN(now) && now <= min}
            onClick={() => {
              go(-step);
            }}
          >
            −
          </button>
          <input
            id={id}
            className={`${BARE} text-center`}
            inputMode="numeric"
            autoComplete="off"
            value={value}
            aria-invalid={error !== undefined || undefined}
            aria-describedby={describedBy}
            onChange={(event) => {
              dismiss();
              onChange(event.target.value);
            }}
          />
          <button
            type="button"
            className={stepper}
            aria-label={strings.common.stepUp(label)}
            disabled={!Number.isNaN(now) && now >= max}
            onClick={() => {
              go(step);
            }}
          >
            +
          </button>
        </div>
        {unit !== undefined && <span className="text-ink-2">{unit}</span>}
      </div>
      {error !== undefined && <FieldError id={`${id}-error`}>{error}</FieldError>}
    </div>
  );
}

/** One screen a picture is shown on, and the shape that screen crops it to. */
export interface CropView {
  readonly label: string;
  readonly aspect: { readonly width: number; readonly height: number };
}

/**
 * A picture as every screen will show it (F6): the stored shape with the
 * part every screen keeps marked (`safe`, a centred share of the width and
 * the height), then one small preview per screen, cropped as that screen
 * crops it (cover, centred). With no picture yet each frame is empty, in its
 * shape, so the owner sees what to shoot.
 */
export function PhotoField({
  label,
  hint,
  src,
  size,
  safe,
  views,
  accept,
  pickLabel,
  removeLabel,
  safeLabel,
  busy = false,
  busyLabel,
  error,
  onPick,
  onRemove,
}: {
  readonly label: string;
  readonly hint: string;
  readonly src: string | null;
  readonly size: MediaSize;
  readonly safe: { readonly width: number; readonly height: number };
  readonly views: readonly CropView[];
  readonly accept: readonly string[];
  readonly pickLabel: string;
  readonly removeLabel: string;
  readonly safeLabel: string;
  readonly busy?: boolean;
  readonly busyLabel?: string;
  readonly error?: string;
  readonly onPick: (file: File) => void;
  readonly onRemove: () => void;
}) {
  const id = useId();
  const ratio = (aspect: { readonly width: number; readonly height: number }) => ({ aspectRatio: `${String(aspect.width)} / ${String(aspect.height)}` });
  const picture = (fit: string) => src !== null && <img src={src} alt="" className={`size-full ${fit} transition-opacity duration-200`} />;
  return (
    <div className="flex flex-col gap-s3" role="group" aria-labelledby={`${id}-label`} data-testid="photo-field">
      <span id={`${id}-label`} className={LABEL}>
        {label}
      </span>
      <p className={HINT}>{hint}</p>
      <div className="flex flex-wrap items-end gap-s5">
        <div className="relative w-full max-w-[20rem] overflow-hidden rounded-card border border-line bg-sunk" style={ratio(size.aspect)} data-testid="photo-main">
          {picture('object-cover')}
          <div
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-control border-2 border-dashed border-on-brand/90"
            style={{
              width: `${String(safe.width * 100)}%`,
              height: `${String(safe.height * 100)}%`,
              boxShadow: SCRIM,
            }}
            aria-hidden="true"
          />
          <span className="absolute bottom-s2 left-s2 rounded-chip bg-ink/70 px-s2 py-s1 text-caption font-semibold text-on-brand">{safeLabel}</span>
        </div>
        <div className="flex flex-col items-start gap-s2">
          <FilePick label={pickLabel} accept={accept} busy={busy} {...(busyLabel !== undefined && { busyLabel })} onPick={onPick} />
          {src !== null && (
            <Button type="button" variant="quiet" disabled={busy} onClick={onRemove}>
              {removeLabel}
            </Button>
          )}
        </div>
      </div>
      <ul className="m-0 flex list-none flex-wrap items-end gap-s4 p-0" aria-label={label}>
        {views.map((view) => (
          <li key={view.label} className="flex flex-col gap-s1" data-testid="photo-view">
            <div className="h-[4.5rem] overflow-hidden rounded-control border border-line bg-sunk" style={ratio(view.aspect)}>
              {picture('object-cover')}
            </div>
            <span className="text-caption text-muted">{view.label}</span>
          </li>
        ))}
      </ul>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </div>
  );
}

/** What `cropToSize` came to: the picture cut to the shape, or why it could not be. */
export type Cropped =
  | { readonly ok: true; readonly picture: Blob }
  | {
      readonly ok: false;
      readonly why: 'too small';
      readonly width: number;
      readonly height: number;
    }
  | { readonly ok: false; readonly why: 'unreadable' };

const LONGEST_KEPT = 2400;

/**
 * A picked photo cut to a slot's shape before it is uploaded, so an owner
 * never has to crop one by hand: the largest centred part of that shape,
 * no wider than 2,400 px, as a JPEG. Refused only when even that part is
 * narrower than the slot's least width.
 */
export async function cropToSize(file: Blob, size: MediaSize): Promise<Cropped> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, why: 'unreadable' };
  }
  const want = size.aspect.width / size.aspect.height;
  const cutWidth = Math.min(bitmap.width, Math.round(bitmap.height * want));
  const cutHeight = Math.round(cutWidth / want);
  if (cutWidth < size.minWidth)
    return {
      ok: false,
      why: 'too small',
      width: bitmap.width,
      height: bitmap.height,
    };
  const outWidth = Math.min(cutWidth, LONGEST_KEPT);
  const outHeight = Math.round(outWidth / want);
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const drawn = canvas.getContext('2d');
  if (drawn === null) return { ok: false, why: 'unreadable' };
  drawn.drawImage(bitmap, Math.round((bitmap.width - cutWidth) / 2), Math.round((bitmap.height - cutHeight) / 2), cutWidth, cutHeight, 0, 0, outWidth, outHeight);
  bitmap.close();
  const picture = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.86);
  });
  return picture === null ? { ok: false, why: 'unreadable' } : { ok: true, picture };
}

/**
 * The list of what to fix before a form saves (F3, after GOV.UK's error
 * summary): shown above the form when a save found problems, it takes the
 * focus on every failed save (`attempt`, counted by the page) so a screen
 * reader reads it, and each line names the field and, with an `anchor`,
 * links to its box and moves the focus there.
 */
export function ProblemSummary({
  problems,
  attempt = 0,
}: {
  readonly problems: readonly {
    readonly label: string;
    readonly message: string;
    readonly anchor?: string;
  }[];
  readonly attempt?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const count = problems.length;
  useEffect(() => {
    if (count > 0) box.current?.focus();
  }, [count, attempt]);
  if (count === 0) return null;
  return (
    <div ref={box} tabIndex={-1} role="alert" className="flex flex-col gap-s2 rounded-card border-2 border-late bg-late-soft p-s4 outline-none motion-safe:animate-fade-in" data-testid="problem-summary">
      <p className="m-0 font-semibold text-late-ink">{strings.common.fixThese(count)}</p>
      <ul className="m-0 flex flex-col gap-s1 pl-s5 text-ink">
        {problems.map((problem) => (
          <li key={`${problem.label}:${problem.message}:${problem.anchor ?? ''}`}>
            {problem.anchor === undefined ? (
              <strong>{problem.label}</strong>
            ) : (
              <a
                href={`#${problem.anchor}`}
                className="font-semibold text-ink underline underline-offset-2 hover:text-brand"
                onClick={(event) => {
                  const field = problem.anchor === undefined ? null : document.getElementById(problem.anchor);
                  if (field === null) return;
                  event.preventDefault();
                  field.scrollIntoView({ block: 'center' });
                  field.focus({ preventScroll: true });
                }}
              >
                {problem.label}
              </a>
            )}
            : {problem.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
