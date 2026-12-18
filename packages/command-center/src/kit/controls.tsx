import { X } from './glyphs.tsx';
import { useEffect, useId, useRef, useState, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ComponentProps, type ReactNode, type Ref, type RefObject, type SubmitEvent } from 'react';
import { ActionGlyph, type ActionIcon } from './icons.tsx';
import { useInBox, useScreen } from './scope.ts';
import { strings } from './strings.ts';
import { buttonVariants } from './ui/button.tsx';
import { cn } from './ui/cn.ts';
import { inputBox, inputClass } from './ui/input.tsx';

/**
 * The few controls every page uses. Every one keeps the label, the hint
 * and the error tied to the input (`aria-describedby`, `aria-invalid`), tap
 * targets at least 44 px, and a visible focus ring (styles.css).
 *
 * A field owns its error: a page hands it a Problem when a check fails, and
 * the field hides it as soon as the person edits, until the page hands it a
 * new one. No page clears an error in its onChange.
 */

/** Something wrong with what a person entered. A new object per check, so the same words shown again are a new problem. */
export interface Problem {
  readonly message: string;
}

export const fieldProblem = (message: string): Problem => ({ message });

/** The error a field shows: the page's problem, until the person edits. */
export function useOwnedError(error: Problem | undefined): {
  readonly shown: string | undefined;
  readonly dismiss: () => void;
} {
  const [dismissed, setDismissed] = useState<Problem>();
  return {
    shown: error !== undefined && error !== dismissed ? error.message : undefined,
    dismiss: () => {
      setDismissed(error);
    },
  };
}

/** `danger` ends or removes something: MIX's destructive, late-ink words, never the brand. On a kit screen the variants are shadcn's button (ui/button.tsx). */
type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
const buttonClass = (kit: boolean, variant: Variant, wide: boolean, className: string | undefined, main = false) =>
  kit ? buttonVariants({ variant, wide, size: main ? 'main' : 'default' }) : ['button', `button-${variant}`, wide && 'button-block', className].filter(Boolean).join(' ');

export function Button({
  variant = 'primary',
  busy = false,
  busyLabel,
  wide = false,
  main = false,
  icon,
  holdFocus = false,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  /** The one action the screen is for: the main control height. */
  readonly main?: boolean;
  readonly variant?: Variant;
  readonly busy?: boolean;
  readonly busyLabel?: string;
  /** The full width of its column. */
  readonly wide?: boolean;
  /** A picture before the words, on a kit screen. */
  readonly icon?: ActionIcon;
  /** While busy it stays focusable (`aria-disabled`) and ignores taps, so focus and the screen reader stay on it while it waits: a yes that answers in place (kit/confirm.tsx). */
  readonly holdFocus?: boolean;
}) {
  const kit = useScreen() !== null;
  const held = busy && holdFocus;
  return (
    <button
      {...rest}
      className={buttonClass(kit, variant, wide, className, main)}
      disabled={(busy && !holdFocus) || rest.disabled}
      aria-disabled={held || rest['aria-disabled']}
      aria-busy={busy || undefined}
      onClick={
        held
          ? (event) => {
              event.preventDefault();
            }
          : rest.onClick
      }
    >
      {busy ? <span className={kit ? 'size-s4 animate-spin rounded-chip border-2 border-current border-r-transparent' : 'spinner'} aria-hidden="true" /> : kit && icon !== undefined && <ActionGlyph icon={icon} />}
      <span>{busy && busyLabel !== undefined ? busyLabel : children}</span>
    </button>
  );
}

export function ButtonLink({
  variant = 'primary',
  wide = false,
  className,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  readonly variant?: Variant;
  readonly wide?: boolean;
}) {
  return <a {...rest} className={buttonClass(useScreen() !== null, variant, wide, className)} />;
}

interface FieldProps {
  readonly label: string;
  readonly optionalLabel?: string;
  readonly hint?: string;
  readonly error?: Problem | undefined;
}

/** How wide a field's box is: the column (`full`), or about ten characters for a number or a code (`short`). */
export type FieldWidth = 'full' | 'short' | 'code' | 'phone';
/** `code`: a one-time code, its digits large and spaced. `phone`: the one field of a sign-up step, large. */
const FIELD_WIDTH = {
  full: `${inputClass} w-full`,
  short: `${inputClass} w-full max-w-[10rem]`,
  code: `${inputBox} h-s7 w-full max-w-[14rem] font-figures text-heading font-bold tracking-[0.3em] tabular-nums`,
  phone: `${inputBox} h-s7 w-full text-heading font-semibold tabular-nums`,
} as const satisfies Record<FieldWidth, string>;
const INPUT = inputClass;
const AFFIXED = 'flex h-control items-stretch overflow-hidden rounded-control border border-field-line bg-surface has-[[aria-invalid=true]]:border-late-ink focus-within:border-brand focus-within:outline-2 focus-within:outline-offset-0 focus-within:outline-brand';

/**
 * A labelled box: the label above it, a hint under the label (the format or an example, "In ringgit, like 3.50"), and its error under the box.
 * `prefix` and `suffix` sit inside the box's edge, quieter than what is typed: the currency before an amount ("RM"), the unit after a number ("minutes").
 */
export function TextField({ label, optionalLabel, hint, error: problemIn, width = 'full', prefix, suffix, onChange, ...input }: FieldProps & { readonly width?: FieldWidth; readonly prefix?: string; readonly suffix?: string } & ComponentProps<'input'>) {
  const made = useId();
  const id = input.id ?? made;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const kit = useScreen() !== null;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const describedBy = [hint !== undefined && hintId, error !== undefined && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={kit ? 'flex flex-col gap-s2' : 'field'}>
      <label className={kit ? 'text-body font-semibold text-ink' : 'label'} htmlFor={id}>
        {label}
        {optionalLabel !== undefined && <span className={kit ? 'font-normal text-muted' : 'label-optional'}>{strings.common.optional(optionalLabel)}</span>}
      </label>
      {hint !== undefined && (
        <p className={kit ? 'text-caption text-wrap text-muted' : 'hint'} id={hintId}>
          {hint}
        </p>
      )}
      {kit && (prefix !== undefined || suffix !== undefined) ? (
        <div className={cn(AFFIXED, width === 'full' ? 'w-full' : 'w-full max-w-[14rem]')}>
          {prefix !== undefined && (
            <span className="flex items-center border-r border-line bg-sunk px-s3 font-semibold text-ink-2" aria-hidden="true">
              {prefix}
            </span>
          )}
          <input
            {...input}
            id={id}
            className="h-full min-w-0 flex-1 bg-transparent px-s3 text-field font-semibold text-ink tabular-nums outline-none placeholder:font-normal placeholder:text-muted"
            aria-invalid={error !== undefined || undefined}
            aria-describedby={describedBy}
            onChange={(event) => {
              dismiss();
              onChange?.(event);
            }}
          />
          {suffix !== undefined && (
            <span className="flex items-center pr-s3 text-ink-2" aria-hidden="true">
              {suffix}
            </span>
          )}
        </div>
      ) : (
        <input
          {...input}
          id={id}
          className={kit ? FIELD_WIDTH[width] : ['input', input.className].filter(Boolean).join(' ')}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            dismiss();
            onChange?.(event);
          }}
        />
      )}
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

/** A field's label on a kit screen: the words, and "(optional)" quieter. */
function LabelWords({ label, optionalLabel }: { readonly label: string; readonly optionalLabel: string | undefined }) {
  return (
    <>
      {label}
      {optionalLabel !== undefined && <span className="font-normal text-muted">{strings.common.optional(optionalLabel)}</span>}
    </>
  );
}

const LABEL = 'text-body font-semibold text-ink';
/** A hint fills its field's width line by line (`text-wrap: wrap`), not the balanced wrap a Chinese page sets for prose. */
const HINT = 'max-w-[65ch] text-caption text-wrap text-muted';

/**
 * A fieldset of controls that answer one question (a birthday's day and
 * month): legend, hint, and one error for the group, owned like a field's
 * (hidden as soon as any control in it changes). Its controls get
 * `aria-invalid` from `invalid`.
 */
export function FieldGroup({
  legend,
  optionalLabel,
  hint,
  error: problemIn,
  className,
  children,
}: {
  readonly legend: string;
  readonly optionalLabel?: string;
  readonly hint?: string;
  readonly error?: Problem | undefined;
  readonly className?: string;
  readonly children: (invalid: boolean) => ReactNode;
}) {
  const id = useId();
  const kit = useScreen() !== null;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  if (kit)
    return (
      <fieldset className="min-w-0" aria-describedby={hint === undefined ? undefined : `${id}-hint`} onChange={dismiss}>
        <legend className={`pb-s2 ${LABEL}`}>
          <LabelWords label={legend} optionalLabel={optionalLabel} />
        </legend>
        <div className="flex flex-col gap-s3">
          {hint !== undefined && (
            <p className={`-mt-s1 ${HINT}`} id={`${id}-hint`}>
              {hint}
            </p>
          )}
          {children(error !== undefined)}
          {error !== undefined && <FieldError>{error}</FieldError>}
        </div>
      </fieldset>
    );
  return (
    <fieldset className={['field', className].filter(Boolean).join(' ')} aria-describedby={hint === undefined ? undefined : `${id}-hint`} onChange={dismiss}>
      <legend className="label">
        {legend}
        {optionalLabel !== undefined && <span className="label-optional">{strings.common.optional(optionalLabel)}</span>}
      </legend>
      {hint !== undefined && (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {children(error !== undefined)}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </fieldset>
  );
}

/**
 * A list of short lines a person edits one at a time (a voucher's terms and
 * conditions): each line its own box with a button that removes it, and a
 * button that adds one, up to `max`, focused as it appears. The page reads
 * the lines as they are and drops the blank ones itself.
 */
export function LinesField({
  legend,
  optionalLabel,
  hint,
  error,
  lines,
  onLines,
  max,
  maxLength,
  words,
}: {
  readonly legend: string;
  readonly optionalLabel?: string;
  readonly hint?: string;
  readonly error?: Problem | undefined;
  readonly lines: readonly string[];
  readonly onLines: (lines: readonly string[]) => void;
  readonly max: number;
  readonly maxLength: number;
  /** A line's name to a screen reader (`line(2)`), its remove button's, and the add button. */
  readonly words: { readonly line: (n: number) => string; readonly remove: (n: number) => string; readonly add: string };
}) {
  const kit = useScreen() !== null;
  const list = useRef<HTMLOListElement>(null);
  const added = useRef(false);
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.querySelector<HTMLTextAreaElement>('li:last-child textarea')?.focus();
  }, [lines.length]);
  return (
    <FieldGroup legend={legend} {...(optionalLabel !== undefined && { optionalLabel })} {...(hint !== undefined && { hint })} error={error}>
      {(invalid) => (
        <>
          {lines.length > 0 && (
            <ol ref={list} className={kit ? 'flex flex-col gap-s2' : undefined}>
              {lines.map((line, at) => (
                // A line has no identity but its place; the boxes are controlled, so a removal shows the right words in each.
                <li key={at} className={kit ? 'flex items-start gap-s2' : undefined}>
                  {/* A box that grows with its words (field-sizing), so a long line reads whole on a phone; a line holds no line break. */}
                  <textarea
                    className={kit ? `${inputBox} min-h-control min-w-0 flex-1 resize-none py-s2 text-field leading-normal [field-sizing:content]` : 'input'}
                    rows={1}
                    aria-label={words.line(at + 1)}
                    aria-invalid={invalid || undefined}
                    autoComplete="off"
                    maxLength={maxLength}
                    value={line}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.preventDefault();
                    }}
                    onChange={(event) => {
                      const typed = event.target.value.replace(/\s*\n\s*/g, ' ');
                      onLines(lines.map((other, index) => (index === at ? typed : other)));
                    }}
                  />
                  <button
                    type="button"
                    className={kit ? buttonVariants({ variant: 'ghost', size: 'icon' }) : 'button button-quiet'}
                    aria-label={words.remove(at + 1)}
                    onClick={() => {
                      onLines(lines.filter((_, index) => index !== at));
                    }}
                  >
                    <X aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>
          )}
          {lines.length < max && (
            <div>
              <Button
                type="button"
                variant="secondary"
                icon="plus"
                onClick={() => {
                  added.current = true;
                  onLines([...lines, '']);
                }}
              >
                {words.add}
              </Button>
            </div>
          )}
        </>
      )}
    </FieldGroup>
  );
}

export interface Choice<V extends string> {
  readonly value: V;
  readonly label: string;
}

/**
 * One question answered by picking: one of the options (radios), or with
 * `multiple` any of them (checkboxes), handed back in the options' order.
 * `chips` lays short words side by side as pills; `list` puts longer ones
 * one per line, a box or a dot before each. Legend, hint and error as a
 * FieldGroup's.
 */
export function ChoiceField<V extends string>(
  props: {
    readonly legend: string;
    readonly optionalLabel?: string;
    readonly hint?: string;
    readonly error?: Problem | undefined;
    readonly look: 'chips' | 'list';
    readonly options: readonly Choice<V>[];
  } & (
    | {
        readonly multiple: true;
        readonly value: readonly V[];
        readonly onValue: (value: readonly V[]) => void;
      }
    | {
        readonly multiple?: false;
        readonly value: V;
        readonly onValue: (value: V) => void;
      }
  ),
) {
  const name = useId();
  const picked = (value: V) => (props.multiple === true ? props.value.includes(value) : props.value === value);
  const pick = (value: V, on: boolean) => {
    if (props.multiple === true) props.onValue(props.options.map((option) => option.value).filter((each) => (each === value ? on : props.value.includes(each))));
    else if (on) props.onValue(value);
  };
  const type = props.multiple === true ? 'checkbox' : 'radio';
  return (
    <FieldGroup
      legend={props.legend}
      {...(props.optionalLabel !== undefined && {
        optionalLabel: props.optionalLabel,
      })}
      {...(props.hint !== undefined && { hint: props.hint })}
      error={props.error}
    >
      {(invalid) => (
        <div className={props.look === 'chips' ? 'flex flex-wrap gap-s2' : 'flex flex-col'}>
          {props.options.map((option) =>
            props.look === 'chips' ? (
              <label
                key={option.value}
                className="relative inline-flex h-control min-w-control cursor-pointer items-center justify-center rounded-chip border border-line-strong bg-surface px-s4 font-medium whitespace-nowrap text-ink-2 hover:bg-sunk has-checked:border-brand has-checked:bg-brand-soft has-checked:text-brand has-checked:hover:bg-brand-soft has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
              >
                <input
                  className="absolute inset-0 cursor-pointer appearance-none rounded-chip focus-visible:outline-none"
                  type={type}
                  name={name}
                  checked={picked(option.value)}
                  aria-invalid={invalid || undefined}
                  onChange={(event) => {
                    pick(option.value, event.target.checked);
                  }}
                />
                <span>{option.label}</span>
              </label>
            ) : (
              <Tick
                key={option.value}
                type={type}
                name={name}
                label={option.label}
                checked={picked(option.value)}
                aria-invalid={invalid || undefined}
                onChange={(event) => {
                  pick(option.value, event.target.checked);
                }}
              />
            ),
          )}
        </div>
      )}
    </FieldGroup>
  );
}

/** A box (or a dot, for a radio) and its words, the whole line a target. */
/** A box or a dot and its label; with a `hint`, the hint quieter under the label and the box beside its first line. */
function Tick({ label, hint, type, ...input }: { readonly label: string; readonly hint?: string | undefined; readonly type: 'checkbox' | 'radio' } & Omit<ComponentProps<'input'>, 'type'>) {
  const id = useId();
  const hintId = `${id}-hint`;
  const round = type === 'radio' ? 'rounded-chip' : 'rounded-control';
  return (
    <label htmlFor={id} className={`flex min-h-control cursor-pointer gap-s3 text-body text-ink ${hint === undefined ? 'items-center' : 'items-start py-s2'}`}>
      <span className="relative inline-flex size-s5 shrink-0">
        <input
          {...input}
          id={id}
          type={type}
          aria-describedby={hint === undefined ? input['aria-describedby'] : hintId}
          className={`peer size-s5 cursor-pointer appearance-none border border-field-line bg-surface ${round} checked:border-brand checked:bg-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`}
        />
        {type === 'checkbox' ? (
          <svg viewBox="0 0 16 16" className="pointer-events-none absolute inset-0 m-auto hidden size-s4 text-on-brand peer-checked:block" aria-hidden="true">
            <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <span className="pointer-events-none absolute inset-0 m-auto hidden size-s2 rounded-chip bg-on-brand peer-checked:block" aria-hidden="true" />
        )}
      </span>
      {hint === undefined ? (
        <span>{label}</span>
      ) : (
        <span className="flex flex-col gap-s1">
          <span>{label}</span>
          <span id={hintId} className={HINT}>
            {hint}
          </span>
        </span>
      )}
    </label>
  );
}

/**
 * A select whose first option names it ("Day"), so its label is for screen
 * readers only. `grow`: its share of a row of selects (default 1), so a
 * longer value ("September") gets the room a shorter one ("29") does not need.
 */
export function Select({
  label,
  grow = 1,
  children,
  ...select
}: {
  readonly label: string;
  readonly grow?: number;
  readonly children: ReactNode;
} & ComponentProps<'select'>) {
  const made = useId();
  const id = select.id ?? made;
  if (useScreen() !== null)
    return (
      <div className="relative min-w-0 flex-1" style={{ flexGrow: grow }}>
        <label className="sr-only" htmlFor={id}>
          {label}
        </label>
        <select {...select} id={id} className={`${INPUT} w-full cursor-pointer appearance-none pr-s6`}>
          {children}
        </select>
        <svg viewBox="0 0 16 16" className="pointer-events-none absolute top-0 right-s3 bottom-0 my-auto size-s4 text-ink-2" aria-hidden="true">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  return (
    <div className="select-field">
      <label className="visually-hidden" htmlFor={id}>
        {label}
      </label>
      <div className="select-wrap">
        <select {...select} id={id} className="select">
          {children}
        </select>
      </div>
    </div>
  );
}

/** How wide a select's box is: the column (`full`), or about 22rem (`choice`), so a pick among short names stays its own size on a wide page. */
type SelectWidth = 'full' | 'choice';
const SELECT_WIDTH = { full: 'relative', choice: 'relative w-full max-w-[22rem]' } as const satisfies Record<SelectWidth, string>;

/** A select that answers a question on its own, with its label and hint shown and an error it owns, as a TextField does. */
export function SelectField({
  label,
  optionalLabel,
  hint,
  error: problemIn,
  width = 'full',
  children,
  onChange,
  ...select
}: {
  readonly label: string;
  readonly optionalLabel?: string;
  readonly hint?: string | undefined;
  readonly error?: Problem | undefined;
  readonly width?: SelectWidth;
  readonly children: ReactNode;
} & ComponentProps<'select'>) {
  const made = useId();
  const id = select.id ?? made;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const kit = useScreen() !== null;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const describedBy = [hint !== undefined && hintId, error !== undefined && errorId].filter(Boolean).join(' ') || undefined;
  const control = (
    <select
      {...select}
      id={id}
      className={kit ? `${INPUT} w-full cursor-pointer appearance-none pr-s7` : 'select'}
      aria-invalid={error !== undefined || undefined}
      aria-describedby={describedBy}
      onChange={(event) => {
        dismiss();
        onChange?.(event);
      }}
    >
      {children}
    </select>
  );
  if (kit)
    return (
      <div className="flex flex-col gap-s2">
        <label className={LABEL} htmlFor={id}>
          <LabelWords label={label} optionalLabel={optionalLabel} />
        </label>
        {hint !== undefined && (
          <p className={HINT} id={hintId}>
            {hint}
          </p>
        )}
        <div className={SELECT_WIDTH[width]}>
          {control}
          <svg viewBox="0 0 16 16" className="pointer-events-none absolute top-0 right-s3 bottom-0 my-auto size-s4 text-ink-2" aria-hidden="true">
            <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
      </div>
    );
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {hint !== undefined && (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      )}
      <div className="select-wrap">{control}</div>
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

/** Lines of text in one box (one term per line), with its label, hint and an error it owns, as a TextField does. Kit screens only. */
export function TextAreaField({ label, optionalLabel, hint, error: problemIn, onChange, ...area }: FieldProps & ComponentProps<'textarea'>) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const describedBy = [hint !== undefined && hintId, error !== undefined && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-s2">
      <label className={LABEL} htmlFor={id}>
        <LabelWords label={label} optionalLabel={optionalLabel} />
      </label>
      {hint !== undefined && (
        <p className={HINT} id={hintId}>
          {hint}
        </p>
      )}
      <textarea
        {...area}
        id={id}
        className="min-h-s8 w-full resize-y rounded-control border border-field-line bg-surface px-s3 py-s2 text-field leading-normal text-ink focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand disabled:cursor-default disabled:bg-sunk disabled:text-muted aria-invalid:border-late-ink"
        aria-invalid={error !== undefined || undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          dismiss();
          onChange?.(event);
        }}
      />
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

export function Checkbox({ label, hint, ...input }: { readonly label: string; readonly hint?: string | undefined } & Omit<ComponentProps<'input'>, 'type'>) {
  const id = useId();
  if (useScreen() !== null) return <Tick {...input} type="checkbox" label={label} hint={hint} />;
  return (
    <label className="checkbox" htmlFor={id}>
      <input {...input} id={id} type="checkbox" />
      <span className="checkbox-box" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="14" height="14">
          <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="checkbox-label">{label}</span>
    </label>
  );
}

/** A digit's box of a one-time code: red-edged while the code is wrong, lit while it is the one being typed into. */
const CODE_BOX =
  'flex h-s7 min-w-0 flex-1 items-center justify-center rounded-control border border-field-line bg-surface font-figures text-heading font-bold text-ink tabular-nums data-invalid:border-late-ink data-lit:border-brand data-lit:outline-2 data-lit:outline-offset-0 data-lit:outline-brand';

/**
 * A one-time code as a row of boxes, one per digit. One real input lies over
 * them and takes the typing, so the SMS autofill of iOS and Android
 * (`autocomplete="one-time-code"`), a paste of the whole code and a password
 * manager each fill every box at once. The lit box moves on with each digit
 * and backspace steps back; the caret always sits after the last digit. Only
 * digits go in, `length` at most. `onComplete` is told the code when its last
 * box is filled, so the page can check it without a press. `resend` sits
 * right under the boxes, flush with them, as words: greyed while `disabled`.
 */
export function CodeBoxes({
  ref,
  label,
  length = 6,
  value,
  onValue,
  onComplete,
  error: problemIn,
  disabled,
  resend,
}: {
  readonly ref?: RefObject<HTMLInputElement | null>;
  /** Words, or words holding a token (a phone number kept on one line). */
  readonly label: ReactNode;
  readonly length?: number;
  readonly value: string;
  readonly onValue: (code: string) => void;
  readonly onComplete?: (code: string) => void;
  readonly error?: Problem | undefined;
  readonly disabled?: boolean;
  readonly resend?: { readonly label: string; readonly disabled: boolean; readonly busy: boolean; readonly onClick: () => void };
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const [focused, setFocused] = useState(false);
  const lit = Math.min(value.length, length - 1);
  const take = (digits: string) => {
    dismiss();
    const code = digits.slice(0, length);
    onValue(code);
    if (code.length === length && code !== value) onComplete?.(code);
  };
  return (
    <div className="flex flex-col gap-s2">
      <label className={LABEL} htmlFor={id}>
        {label}
      </label>
      <div className="relative flex w-full max-w-[22rem] gap-s2" data-code-boxes="">
        {Array.from({ length }, (_, at) => (
          <div key={at} aria-hidden="true" data-code-box="" data-lit={(focused && at === lit) || undefined} data-invalid={error !== undefined || undefined} className={CODE_BOX}>
            {value[at] ?? ''}
            {focused && at === value.length && <span className="h-[1.1em] w-[0.125rem] animate-caret bg-brand motion-reduce:animate-none" />}
          </div>
        ))}
        <input
          ref={ref}
          id={id}
          className="absolute inset-0 size-full cursor-text text-heading opacity-0"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          name="code"
          value={value}
          disabled={disabled}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={error === undefined ? undefined : errorId}
          onFocus={() => {
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
          }}
          onSelect={(event) => {
            const input = event.currentTarget;
            const end = input.value.length;
            if (input.selectionStart !== end || input.selectionEnd !== end) input.setSelectionRange(end, end);
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text').replace(/\D/g, '');
            if (pasted === '') return;
            event.preventDefault();
            take(pasted.length >= length ? pasted : value + pasted);
          }}
          onChange={(event) => {
            take(event.target.value.replace(/\D/g, ''));
          }}
        />
      </div>
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
      {resend !== undefined && (
        <button type="button" className={CODE_RESEND} disabled={resend.disabled || resend.busy} aria-busy={resend.busy || undefined} onClick={resend.onClick}>
          {resend.label}
        </button>
      )}
    </div>
  );
}

/** The resend under the code boxes: words in the action colour with a full-size tap area, greyed while it waits. */
const CODE_RESEND =
  'relative mt-s1 self-start cursor-pointer text-body font-semibold text-brand underline underline-offset-2 tabular-nums before:absolute before:-inset-x-s2 before:-inset-y-s3 hover:text-brand-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-default disabled:text-muted disabled:no-underline';

export function FieldError({ id, children }: { readonly id?: string; readonly children: ReactNode }) {
  const kit = useScreen() !== null;
  return (
    <p className={kit ? 'flex items-center gap-s2 text-body font-medium text-late-ink' : 'field-error'} id={id}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="M8 4.5v4.2M8 11.2v.3" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
      <span>{children}</span>
    </p>
  );
}

const NOTICE = {
  error: 'border-late-soft bg-late-soft text-late-ink',
  warning: 'border-warn-line bg-warn-soft text-warn-ink',
  info: 'border-line bg-surface text-ink',
  success: 'border-ok-soft bg-ok-soft text-ok',
} as const;

/**
 * A message about the whole form: `success` for something the person just got (cashback added). `role="alert"` (an error) or `status` so a screen reader hears it when it appears;
 * `announce={false}` drops that where the words are read another way (a confirm named by its question). With `ref`,
 * the page moves focus to it (kit/confirm.tsx says a result where focus lands): focus then reads it, named by its
 * words, and no live role reads it a second time.
 */
export function Notice({ tone, children, action, ref, announce = true }: { readonly tone: keyof typeof NOTICE; readonly children: ReactNode; readonly action?: ReactNode; readonly ref?: Ref<HTMLDivElement>; readonly announce?: boolean }) {
  const kit = useScreen() !== null;
  const inBox = useInBox();
  const words = useId();
  const focused = ref !== undefined;
  return (
    <div
      ref={ref}
      tabIndex={focused ? -1 : undefined}
      className={`${kit ? `flex flex-wrap items-center justify-between gap-s3 rounded-control border px-s4 py-s3 font-medium ${tone === 'info' && inBox ? 'border-transparent bg-sunk text-ink-2' : NOTICE[tone]}` : `notice notice-${tone}`}${focused ? ' focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand' : ''}`}
      role={focused ? 'group' : announce ? (tone === 'error' ? 'alert' : 'status') : undefined}
      aria-labelledby={focused ? words : undefined}
    >
      <p id={focused ? words : undefined}>{children}</p>
      {action}
    </div>
  );
}

type BarTone = 'changed' | 'done';
const BAR_NOTE = { changed: 'text-warn-ink', done: 'text-ok' } as const satisfies Record<BarTone, string>;

/** Short fields side by side (numbers in minutes): two to a line from a tablet's width, one on a phone. */
export function FieldGrid({ children }: { readonly children: ReactNode }) {
  return <div className="grid grid-cols-1 items-start gap-x-s5 gap-y-s4 tablet:grid-cols-2">{children}</div>;
}

/**
 * A form with its one submit: it stops the browser's own submit and check,
 * shows the form's failure above the button, busy while the answer comes.
 * The button is full width, or with `also` (more buttons about the form)
 * its own width with them beside it, or in a bar at the screen's foot
 * (`bar`). Fields own their errors (TextField).
 */
export function Form({
  label,
  onSubmit,
  submit,
  busy = false,
  busyLabel,
  failure,
  also,
  submitVariant = 'primary',
  bar,
  children,
}: {
  /** The form's name for a screen reader, when the screen holds more than one. */
  readonly label?: string;
  readonly onSubmit: () => void;
  readonly submit: string;
  readonly busy?: boolean;
  readonly busyLabel?: string;
  readonly failure?: string | undefined;
  readonly also?: ReactNode;
  /** `secondary` when the form is not the screen's main action. */
  readonly submitVariant?: 'primary' | 'secondary';
  /**
   * A long form (settings): the submit sits in a bar stuck to the foot of
   * the screen, with a note beside it, what the form holds now (`changed`:
   * "Unsaved changes") or what the last save came to (`done`); a failure
   * shows there in its place.
   */
  readonly bar?: { readonly note?: string; readonly tone?: BarTone };
  readonly children: ReactNode;
}) {
  return (
    <form
      className="flex flex-col gap-s4"
      aria-label={label}
      noValidate
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        if (!busy) onSubmit();
      }}
    >
      {children}
      {bar === undefined && failure !== undefined && <Notice tone="error">{failure}</Notice>}
      {bar !== undefined ? (
        // Stuck to the foot of the screen, over the phone's tab bar and the status bar, while the form runs on below it; at the form's end it rests in place.
        <div className="sticky bottom-[calc(var(--spacing-tabbar)+var(--spacing-statusbar))] z-10 -mr-page-end -ml-s4 flex items-center justify-between gap-s3 border-t border-line bg-surface py-s3 pr-page-end pl-s4 tablet:bottom-[calc(var(--spacing-statusbar)+var(--spacing-s3))] tablet:mx-0 tablet:px-s4 tablet:rounded-card tablet:border tablet:shadow-float">
          <p role={failure === undefined ? 'status' : 'alert'} className={cn('flex min-w-0 items-center gap-s2 font-semibold', failure !== undefined ? 'text-late-ink' : BAR_NOTE[bar.tone ?? 'changed'])}>
            {(failure ?? bar.note) !== undefined && <span className="size-s2 shrink-0 rounded-chip bg-current" aria-hidden="true" />}
            {failure ?? bar.note}
          </p>
          <Button type="submit" variant={submitVariant} busy={busy} {...(busyLabel !== undefined && { busyLabel })}>
            {submit}
          </Button>
        </div>
      ) : also === undefined ? (
        <Button type="submit" variant={submitVariant} busy={busy} {...(busyLabel !== undefined && { busyLabel })} wide>
          {submit}
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-s3">
          <Button type="submit" variant={submitVariant} busy={busy} {...(busyLabel !== undefined && { busyLabel })}>
            {submit}
          </Button>
          {also}
        </div>
      )}
    </form>
  );
}

/**
 * One of a few cards picked by a tap (a voucher at the counter): a radio
 * per card, the picked one drawn as the kiosk's selected chip, a 3 px
 * action-red edge on the soft ground.
 */
export function CardChoice<V extends string>({
  legend,
  value,
  onValue,
  options,
}: {
  readonly legend: string;
  readonly value: V | null;
  readonly onValue: (value: V) => void;
  readonly options: readonly { readonly value: V; readonly card: ReactNode }[];
}) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className={`pb-s3 ${LABEL}`}>{legend}</legend>
      <div className="flex flex-col gap-s3">
        {options.map((option) => (
          <label
            key={option.value}
            className="relative block cursor-pointer rounded-card has-checked:[&>article]:bg-brand-soft has-checked:[&>article]:outline-3 has-checked:[&>article]:-outline-offset-2 has-checked:[&>article]:outline-brand has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={option.value === value}
              onChange={() => {
                onValue(option.value);
              }}
            />
            {option.card}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * A picture a person picks from their device: its preview (or a dashed empty
 * frame), a button that opens the file picker, and one that takes it off.
 * The page uploads what `onPick` hands it and passes the stored picture back
 * as `src`; `accept` is the content types the upload slot takes. `aspect`,
 * the shape a slot needs (kit/media.ts MediaSize): the frame takes that shape
 * and shows the whole picture in it, so a 3:1 logo reads as it will be used.
 */
export function PictureField({ label, hint, src, accept, aspect, pickLabel, removeLabel, busy = false, busyLabel, error, onPick, onRemove }: { readonly label: string; readonly hint?: string; readonly src: string | null; readonly accept: readonly string[]; readonly aspect?: { readonly width: number; readonly height: number }; readonly pickLabel: string; readonly removeLabel: string; readonly busy?: boolean; readonly busyLabel?: string; readonly error?: string; readonly onPick: (file: File) => void; readonly onRemove: () => void }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-s2" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="text-body font-semibold text-ink">
        {label}
      </span>
      {hint !== undefined && <p className="text-caption text-wrap text-muted">{hint}</p>}
      <div className="flex flex-wrap items-center gap-s4">
        <div
          className={`flex shrink-0 items-center justify-center overflow-hidden rounded-control border-2 border-dashed border-line bg-sunk ${aspect === undefined ? 'size-[5rem]' : 'h-[6rem] max-w-full'}`}
          {...(aspect !== undefined && { style: { aspectRatio: `${String(aspect.width)} / ${String(aspect.height)}` } })}
        >
          {src !== null && <img src={src} alt={label} className={`size-full ${aspect === undefined ? 'object-cover' : 'object-contain'}`} data-testid="picture-preview" />}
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
      {error !== undefined && <FieldError>{error}</FieldError>}
    </div>
  );
}

/**
 * A button that opens the device's file picker and hands the page the file
 * picked; `accept` is the content types or extensions the picker offers.
 * Picking sends nothing anywhere: the page decides what is done with the
 * file. The same file can be picked again.
 */
export function FilePick({ label, accept, busy = false, busyLabel, onPick }: { readonly label: string; readonly accept: readonly string[]; readonly busy?: boolean; readonly busyLabel?: string; readonly onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="secondary" busy={busy} {...(busyLabel !== undefined && { busyLabel })} onClick={() => input.current?.click()}>
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file !== undefined) onPick(file);
        }}
      />
    </>
  );
}
