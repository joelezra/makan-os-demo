import { useId, useMemo, useRef, useState, type ComponentProps, type RefObject } from 'react';
import { Popover } from 'radix-ui';
import { FieldError, useOwnedError, type Problem } from './controls.tsx';
import { locale, strings } from './strings.ts';
import { inputBox } from './ui/input.tsx';

/** A country a number can be of: its ISO code (MY) and its dial code without the plus (60). */
export interface DialCountry {
  readonly code: string;
  readonly dial: string;
}

/** The flag of an ISO country code, as the two regional-indicator letters that draw it. */
export function flagOf(code: string): string {
  const letters = code.toUpperCase();
  return String.fromCodePoint(0x1f1e6 + letters.charCodeAt(0) - 65, 0x1f1e6 + letters.charCodeAt(1) - 65);
}

const names = new Map<string, Intl.DisplayNames>();
/** A country's name in the page's language: "Malaysia", "马来西亚". */
export function countryName(code: string): string {
  const language = locale();
  let display = names.get(language);
  if (display === undefined) {
    display = new Intl.DisplayNames([language], { type: 'region' });
    names.set(language, display);
  }
  return display.of(code) ?? code;
}

const FIELD = `${inputBox} h-s7 text-heading font-semibold tabular-nums`;

/**
 * A phone number as a person gives it: the country first (its flag, name
 * and dial code, a list to search, the pinned ones on top), then the
 * national number. The page owns which countries there are and which one a
 * number means (libphonenumber, in the feature's values module); this draws
 * them. A country's name is written in the page's language.
 */
export function PhoneField({
  ref,
  label,
  hint,
  error: problemIn,
  countries,
  pinned,
  country,
  onCountry,
  onChange,
  ...input
}: {
  readonly ref?: RefObject<HTMLInputElement | null>;
  readonly label: string;
  readonly hint?: string;
  /** What is wrong, owned as a TextField owns it: hidden as soon as the person edits. */
  readonly error?: Problem | undefined;
  readonly countries: readonly DialCountry[];
  /** The countries listed first, in this order (the group's markets). */
  readonly pinned: readonly string[];
  readonly country: string;
  readonly onCountry: (code: string) => void;
} & Omit<ComponentProps<'input'>, 'ref'>) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const { shown: error, dismiss } = useOwnedError(problemIn);
  const describedBy = [hint !== undefined && hintId, error !== undefined && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="flex flex-col gap-s2">
      <label className="text-body font-semibold text-ink" htmlFor={id}>
        {label}
      </label>
      {hint !== undefined && (
        <p className="text-caption text-wrap text-muted" id={hintId}>
          {hint}
        </p>
      )}
      <div className="flex gap-s2">
        <CountryPicker
          countries={countries}
          pinned={pinned}
          country={country}
          onCountry={(code) => {
            dismiss();
            onCountry(code);
          }}
          invalid={error !== undefined}
        />
        <input
          {...input}
          ref={ref}
          id={id}
          className={`${FIELD} w-full min-w-0 flex-1`}
          aria-invalid={error !== undefined || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            dismiss();
            onChange?.(event);
          }}
        />
      </div>
      {error !== undefined && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}

function CountryPicker({ countries, pinned, country, onCountry, invalid }: { readonly countries: readonly DialCountry[]; readonly pinned: readonly string[]; readonly country: string; readonly onCountry: (code: string) => void; readonly invalid: boolean }) {
  const words = strings.phone;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const named = useMemo(() => countries.map((each) => ({ ...each, name: countryName(each.code), flag: flagOf(each.code) })).sort((a, b) => a.name.localeCompare(b.name, locale())), [countries]);
  const picked = named.find((each) => each.code === country);
  const query = search.trim().toLowerCase().replace(/^\+/, '');
  const matching = named.filter((each) => query === '' || each.name.toLowerCase().includes(query) || each.code.toLowerCase() === query || each.dial.startsWith(query));
  const top = query === '' ? pinned.flatMap((code) => matching.filter((each) => each.code === code)) : [];
  const rest = query === '' ? matching.filter((each) => !pinned.includes(each.code)) : matching;
  const choose = (code: string) => {
    onCountry(code);
    setOpen(false);
    setSearch('');
  };
  const option = (each: (typeof named)[number]) => (
    <li key={each.code} role="none">
      <button
        type="button"
        role="option"
        aria-selected={each.code === country}
        className="flex min-h-control w-full cursor-pointer items-center gap-s3 rounded-control px-s3 text-left text-body text-ink hover:bg-sunk focus-visible:bg-sunk focus-visible:outline-2 focus-visible:outline-brand aria-selected:font-semibold"
        onClick={() => {
          choose(each.code);
        }}
      >
        <span aria-hidden="true">{each.flag}</span>
        <span className="min-w-0 flex-1 truncate">{each.name}</span>
        <span className="text-muted tabular-nums">+{each.dial}</span>
      </button>
    </li>
  );
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <Popover.Trigger
        type="button"
        aria-label={picked === undefined ? words.country : words.countryNamed(picked.name, `+${picked.dial}`)}
        aria-invalid={invalid || undefined}
        className={`${inputBox} inline-flex h-s7 shrink-0 cursor-pointer items-center gap-s2 text-heading font-semibold tabular-nums`}
        data-testid="phone-country"
      >
        <span aria-hidden="true">{picked?.flag}</span>
        <span>+{picked?.dial}</span>
        <svg viewBox="0 0 16 16" className="size-s4 text-ink-2" aria-hidden="true">
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={8}
          collisionPadding={16}
          className="z-50 flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-[min(20rem,calc(100vw-2rem))] flex-col gap-s2 rounded-control border border-line bg-surface p-s2 font-sans text-body text-ink shadow-float data-[state=open]:animate-pop-in motion-reduce:animate-none"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchInput.current?.focus();
          }}
        >
          <input
            ref={searchInput}
            type="search"
            aria-label={words.search}
            placeholder={words.search}
            className={`${inputBox} h-control w-full text-field`}
            value={search}
            autoComplete="off"
            onChange={(event) => {
              setSearch(event.target.value);
            }}
            onKeyDown={(event) => {
              const first = [...top, ...rest][0];
              if (event.key === 'Enter' && first !== undefined) {
                event.preventDefault();
                choose(first.code);
              }
            }}
          />
          <ul role="listbox" aria-label={words.country} className="m-0 flex list-none flex-col overflow-y-auto p-0">
            {top.map(option)}
            {top.length > 0 && rest.length > 0 && <li role="separator" className="my-s1 border-t border-line" />}
            {rest.map(option)}
            {top.length + rest.length === 0 && (
              <li role="none" className="px-s3 py-s2 text-muted">
                {words.noMatch}
              </li>
            )}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
