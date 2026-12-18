import { ArrowRight, Award, CreditCard, Gift, Info, ShoppingBag, TicketPercent, UserRoundPlus, X, type Glyph } from './glyphs.tsx';
import { Dialog, Popover } from 'radix-ui';
import { Fragment, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { BAND_LOGO, type Face } from './brand.tsx';
import { Disclosure } from './blocks.tsx';
import { QrCode, ScanCode } from './codes.tsx';
import { useScreenAwake } from './device.ts';
import { LanguageMenu } from './language.tsx';
import { Heading } from './screen.tsx';
import { useLevel } from './scope.ts';
import { strings } from './strings.ts';
import { UiAvatar, initialsOf } from './ui/avatar.tsx';
import { UiBadge } from './ui/badge.tsx';
import { cn } from './ui/cn.ts';
import { UiDialog, UiDialogContent, UiDialogTrigger } from './ui/dialog.tsx';

/**
 * A member's own page, as the approved mock lays it out
 * (makan-os-design studio/member): the brand's band with its mark, the
 * language button, a greeting and the member's name (MemberHero); their tier
 * and cashback on one white card over the band, the member QR with the
 * member number on its red block (MemberStanding); the vouchers as rows
 * (TicketRow); the dark invite card (InviteCard); and a list of rows
 * (ListCard of ListRow). What is not built yet says Soon, never a number.
 * Screen draws a page with a MemberHero in the member look (kit.css).
 */

export type RowIcon = 'invite' | 'store' | 'gift';
const ROW_ICONS = { invite: UserRoundPlus, store: ShoppingBag, gift: Gift } as const satisfies Record<RowIcon, Glyph>;

/** The brand on its band: its logo alone (the logo carries the name), else its initials on a small white tile, then its name; one image to a screen reader, named for the brand. */
function BandMark({ face }: { readonly face: Face }) {
  if (face.logoUrl !== undefined) return <img className={BAND_LOGO} src={face.logoUrl} alt={face.name} />;
  return (
    <span role="img" aria-label={face.name} className="flex min-w-0 items-center gap-s2 text-body font-bold">
      <span className="flex size-[1.75rem] shrink-0 items-center justify-center rounded-[0.5rem] bg-surface text-[0.6875rem] leading-none font-extrabold text-brand-field">
        {initialsOf(face.name)}
      </span>
      <span className="truncate">{face.name}</span>
    </span>
  );
}

/**
 * The band at the top: the brand and the language button, then the member's
 * initials (a figure when the page has no name), the greeting over their
 * name and the title (the page's h1: their name). Two soft glows give it
 * depth; neither sits under words, so white stays 4.5:1 on it. With the
 * group's header photo (`photoUrl`), the photo covers the band under a dark
 * tint (--photo-tint) that keeps the white words readable, in place of the
 * glows; it fades in over the red once loaded, and the band keeps its height.
 */
export function MemberHero({ face, photoUrl = null, title, name, greeting, focus = false }: { readonly face: Face | null; readonly photoUrl?: string | null; readonly title: string; readonly name: string | null; /** Said over the name, by the time of day; none without a name. */ readonly greeting: string; readonly focus?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  return (
    <header className="relative overflow-hidden bg-brand-field pb-[4.75rem] text-on-brand print:hidden">
      {photoUrl !== null && <HeroPhoto src={photoUrl} />}
      <div className="relative mx-auto flex w-full max-w-[30rem] flex-col gap-[1.375rem] px-s5 pt-[1.125rem]">
        {photoUrl === null && (
          <>
            <span className="pointer-events-none absolute top-[-1.875rem] right-[-7.5rem] size-[18.75rem] rounded-chip bg-[radial-gradient(circle,var(--glow-light),transparent_70%)]" aria-hidden="true" />
            <span className="pointer-events-none absolute bottom-[-13.5rem] left-[-3.75rem] size-[16.25rem] rounded-chip bg-[radial-gradient(circle,var(--glow-dark),transparent_70%)]" aria-hidden="true" />
          </>
        )}
        <div className="relative flex min-h-[2.25rem] items-center justify-between gap-s3">
          {face !== null ? <BandMark face={face} /> : <span />}
          <LanguageMenu onBand />
        </div>
        <div className="relative flex items-center gap-[0.875rem]">
          <span className="flex size-[3.25rem] shrink-0 items-center justify-center rounded-chip bg-surface text-heading font-extrabold text-brand-field ring-4 ring-on-brand/20" aria-hidden="true">
            {name === null ? <UiAvatar initials="" /> : initialsOf(name)}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            {name !== null && <span className="text-[0.875rem]">{greeting}</span>}
            <h1 ref={heading} tabIndex={-1} className="font-name text-title leading-[1.2] font-bold tracking-[-0.01em] text-balance [overflow-wrap:anywhere] outline-none">
              {title}
            </h1>
          </div>
        </div>
      </div>
    </header>
  );
}

/** The band's photo: it covers the band, hidden until loaded and then faded in over the red, under the tint. Decorative: the page names the brand in words. */
function HeroPhoto({ src }: { readonly src: string }) {
  const [loaded, setLoaded] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setLoaded(picture.current?.complete === true && picture.current.naturalWidth > 0);
  }, [src]);
  return (
    <span className="pointer-events-none absolute inset-0" aria-hidden="true" data-testid="hero-photo">
      <img ref={picture} className={cn('size-full object-cover transition-opacity duration-300 motion-reduce:transition-none', loaded ? 'opacity-100' : 'opacity-0')} src={src} alt="" decoding="async" onLoad={() => {
          setLoaded(true);
        }} />
      <span className="absolute inset-0 bg-[image:var(--photo-tint)]" data-testid="hero-tint" />
    </span>
  );
}

/** A member's tier: its badge (a picture that carries the tier, from the group's tier-badge slot) over its name, or the name alone when the group gave it none. */
export interface TierView {
  readonly label: string;
  readonly name: string;
  readonly badgeUrl: string | null;
}

/**
 * The group's tiers as the sheet lists them: each tier's badge, name, what
 * reaches it and its cashback rate when the group set one, the member's own
 * marked; how moving up works, and an example at the member's tier when it
 * has a rate. Every figure comes from the group's membership programme.
 */
export interface TierDetailsView {
  readonly title: string;
  readonly lead: string;
  readonly tiers: readonly { readonly name: string; readonly badgeUrl: string | null; readonly reach: string; readonly current: boolean; readonly rate: { readonly value: string; readonly label: string } | null }[];
  /** The mark on the member's own tier. */
  readonly currentLabel: string;
  readonly how: { readonly title: string; readonly lines: readonly string[] };
  /** What a meal gives at the member's tier, e.g. "Example: a RM40 meal at Mala Kaki gives RM0.60 cashback."; null when their tier has no rate. */
  readonly example: string | null;
  readonly closeLabel: string;
}

/** A line of plain and bold runs, as the group wrote it (`**` around the bold). */
export type RichLine = readonly { readonly text: string; readonly bold: boolean }[];

/** The group's cashback terms in short, as the bubble hanging from the cashback's info button shows them, with the way to the full terms. */
export interface CashbackTermsView {
  readonly title: string;
  readonly lines: readonly RichLine[];
  readonly more: { readonly label: string; readonly href: string };
  readonly closeLabel: string;
}

/** What the cashback's info button opens: the tiers, or the group's cashback terms in short. */
export type CashbackSheet = { readonly kind: 'tiers'; readonly tiers: TierDetailsView } | { readonly kind: 'terms'; readonly terms: CashbackTermsView };

/**
 * A member's cashback: the group's cashback picture (else a card icon and the
 * label) over the amount, and an info button at its top right (the group's
 * info picture, else an i) that opens `info.sheet`: the terms in a bubble
 * hanging from the button, the tiers from the bottom of the screen. Money is never drawn stale: before the amount is read, `amount`
 * is null and a quiet bar holds its place; before the sheet is read,
 * `info.sheet` is null and the button waits, disabled. No `info`, no button.
 */
export interface CashbackView {
  readonly label: string;
  readonly amount: string | null;
  readonly iconUrl: string | null;
  readonly info: { readonly label: string; readonly sheet: CashbackSheet | null; readonly iconUrl: string | null } | null;
}

/** The member QR as the card shows it: the pass, read out by `label`, with the face's square logo (else its short mark) in its middle, and the member number under it. */
export interface MemberQrView {
  readonly value: string;
  readonly label: string;
  readonly testId: string;
  readonly number?: { readonly label: string; readonly value: string };
  /** The member's own invite code, under the number; its line keeps its place until it is read, and when the member has none. */
  readonly code?: { readonly label: string; readonly value: string };
  /** The code made big for the scanner (MemberScan): the button's name, the hint under the code, the view's title and its line on brightness. */
  readonly scan: { readonly open: string; readonly hint: string; readonly title: string; readonly brightness: string };
}

/**
 * The member's card over the band: the tier (badge over name) and the
 * cashback side by side, then the member QR on a red block, the brand's mark
 * in its middle, for the counter's scanner. Every part has a fixed size, so
 * the card is as tall loading as ready; a part not read yet is left blank.
 */
export function MemberStanding({ title, tier, cashback, qr, face }: { readonly title: string; readonly tier: TierView | null; readonly cashback: CashbackView | null; readonly qr: MemberQrView; readonly face: Face | null }) {
  // The amount at the tier name's size and leading, so the two sit as one line across the card.
  const figure = 'max-w-full truncate text-[1.25rem] leading-[1.2] font-extrabold tracking-[-0.02em] tabular-nums';
  const mark = face === null ? '' : (face.mark ?? initialsOf(face.name).toUpperCase());
  return (
    <section aria-label={title} className="relative -mt-[5rem] rounded-[1.25rem] bg-surface p-[1.125rem] shadow-float">
      <div className="grid grid-cols-[1fr_1px_1fr] grid-rows-[4.5rem_auto] items-center gap-x-s4 gap-y-s2">
        <TierFace tier={tier} />
        <span className="col-start-2 row-span-2 row-start-1 h-full bg-line" aria-hidden="true" />
        <div className="relative col-start-3 row-start-1 flex h-[4.5rem] items-center justify-center" data-testid="cashback-card">
          {cashback === null ? null : cashback.iconUrl !== null ? (
            <img className="h-[4.5rem] w-auto max-w-full object-contain" src={cashback.iconUrl} alt={cashback.label} />
          ) : (
            <span className="flex items-center gap-[0.375rem] text-caption text-ink-2 [&_svg]:size-s4">
              <CreditCard aria-hidden="true" />
              {cashback.label}
            </span>
          )}
          {cashback?.info != null && <InfoButton label={cashback.info.label} sheet={cashback.info.sheet} iconUrl={cashback.info.iconUrl} />}
        </div>
        <span className={cn(figure, 'col-start-3 row-start-2 self-baseline justify-self-center', cashback?.amount == null ? 'text-line-strong' : 'text-ink')} data-testid="cashback-amount">{cashback?.amount ?? <span className="inline-block h-[0.8em] w-[4.5ch] rounded-[0.375rem] bg-sunk" aria-hidden="true" data-testid="cashback-pending" />}</span>
      </div>
      <div className="mt-s4 flex flex-col items-center gap-s3 rounded-[1rem] bg-[linear-gradient(180deg,var(--brand-field-top),var(--brand-field))] p-s4">
        <MemberScan qr={qr}>
          <QrCode value={qr.value} label={qr.label} testId={qr.testId} ecc="H" framed={false} />
          {face?.squareLogoUrl !== undefined ? (
            <img className="absolute top-1/2 left-1/2 size-[18%] -translate-x-1/2 -translate-y-1/2 rounded-[0.375rem] bg-surface object-contain ring-2 ring-surface" src={face.squareLogoUrl} alt="" data-testid="qr-logo" />
          ) : mark === '' ? null : (
            <span className="absolute top-1/2 left-1/2 flex size-[18%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[0.375rem] bg-brand-field text-[0.75rem] leading-none font-extrabold text-on-brand ring-2 ring-surface" aria-hidden="true" data-testid="qr-mark">
              {mark}
            </span>
          )}
        </MemberScan>
        <div className="flex flex-col items-center gap-s1 text-caption text-on-brand">
          <p className="flex h-[1.25rem] items-center gap-s2">
            {qr.number !== undefined && (
              <>
                {qr.number.label}
                <span className="font-bold tabular-nums" data-testid="member-number">
                  {qr.number.value}
                </span>
              </>
            )}
          </p>
          <p className="flex h-[1.25rem] items-center gap-s2">
            {qr.code !== undefined && (
              <>
                {qr.code.label}
                <span className="font-bold tracking-wide" data-testid="member-code">
                  {qr.code.value}
                </span>
              </>
            )}
          </p>
          <p className="flex h-[1.25rem] items-center">{qr.scan.hint}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * Room the scan view keeps around the code. Upright, the words sit above and
 * below it, measured (wordsHeight), and its side gutters beside it. Turned on
 * its side, the words sit beside it: their column, the gap and the gutters
 * across, and the padding top and bottom. The code's own quiet zone is part
 * of its side.
 */
const SCAN_GUTTERS_PX = 32;
const SCAN_WORDS_BESIDE_PX = 352 + 32;
const SCAN_EDGES_PX = 48;
const SCAN_MOST_PX = 480;

interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

let screenSeen: ScreenSize = { width: 0, height: 0 };

/** The window's size, the same object until it changes, so React sees no change where there is none. */
function screenNow(): ScreenSize {
  if (screenSeen.width !== innerWidth || screenSeen.height !== innerHeight) screenSeen = { width: innerWidth, height: innerHeight };
  return screenSeen;
}

const NO_SCREEN: ScreenSize = { width: SCAN_MOST_PX, height: SCAN_MOST_PX };

function onResize(change: () => void): () => void {
  addEventListener('resize', change);
  return () => {
    removeEventListener('resize', change);
  };
}

/** The code's side in px: on its side (CSS's `landscape:`, wider than tall) the words are beside it; upright, `words` px of the height are theirs. */
function scanSide(screen: ScreenSize, words: number): number {
  return screen.width > screen.height
    ? Math.min(screen.height - SCAN_EDGES_PX, screen.width - SCAN_WORDS_BESIDE_PX - SCAN_GUTTERS_PX, SCAN_MOST_PX)
    : Math.min(screen.width - SCAN_GUTTERS_PX, screen.height - words, SCAN_MOST_PX);
}

/**
 * The height the upright view's words take from the screen, as laid out in
 * the member's language: every child but the code, the gaps between all of
 * them, and the padding top and bottom. A longer line (Malay's brightness
 * line wraps to three) takes it from the code, so the view never scrolls.
 */
function wordsHeight(view: HTMLElement, code: Element | null): number {
  const style = getComputedStyle(view);
  const px = (value: string) => Number.parseFloat(value) || 0;
  const children = [...view.children];
  const words = children.filter((child) => child !== code).reduce((sum, child) => sum + child.getBoundingClientRect().height, 0);
  return Math.ceil(words + px(style.rowGap) * (children.length - 1) + px(style.paddingTop) + px(style.paddingBottom));
}

/**
 * The card's code as a button that opens it big for the scanner, at the
 * kiosk or the counter: the whole screen white, in every look and with the
 * browser's own darkening (auto-dark) kept off it, the code as large as the
 * screen allows (ScanCode, read again when the screen turns), the member
 * number under it (beside it when the screen is on its side, so a short
 * screen still gives the code its height), a line asking for the brightness
 * up and the code held still, read as the view's description, and the screen
 * kept awake while it is open. The phone's back button closes it. `children`
 * is the code as the card draws it.
 */
function MemberScan({ qr, children }: { readonly qr: MemberQrView; readonly children: ReactNode }) {
  const [open, setOpen] = useOpenWithBack();
  const screen = useSyncExternalStore(onResize, screenNow, () => NO_SCREEN);
  const [words, setWords] = useState(0);
  const code = useRef<HTMLDivElement>(null);
  const watching = useRef<ResizeObserver | null>(null);
  // Measured as the view mounts, before it is painted, and again when a line rewraps (a font arriving, the screen turned).
  const measured = useCallback((view: HTMLDivElement | null) => {
    watching.current?.disconnect();
    watching.current = null;
    if (view === null) return;
    const measure = () => {
      setWords(wordsHeight(view, code.current));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const child of view.children) if (child !== code.current) observer.observe(child);
    watching.current = observer;
  }, []);
  useScreenAwake(open);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" aria-label={qr.scan.open} className="relative block w-[11.5rem] cursor-pointer rounded-[0.875rem] bg-surface p-s2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-brand">
          {children}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          ref={measured}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center-safe gap-s4 overflow-y-auto bg-scan-ground scheme-only-light landscape:grid landscape:grid-cols-[auto_minmax(0,22rem)] landscape:grid-rows-[1fr_auto_auto_1fr] landscape:justify-items-center landscape:gap-x-s6 px-s4 pt-[max(var(--s5),env(safe-area-inset-top))] pb-[max(var(--s5),env(safe-area-inset-bottom))] text-center font-sans text-body text-scan-ink outline-none data-[state=open]:animate-fade-in motion-reduce:animate-none"
          data-testid={`${qr.testId}-scan-view`}
        >
          <Dialog.Title className="text-heading font-extrabold landscape:col-start-2 landscape:row-start-2">{qr.scan.title}</Dialog.Title>
          <div ref={code} className="landscape:col-start-1 landscape:row-span-full landscape:self-center">
            <ScanCode value={qr.value} label={qr.label} testId={`${qr.testId}-scan`} side={scanSide(screen, words)} />
          </div>
          {/* One box under the code, so a member number that loads while the view is open resizes it and the words are measured again. */}
          <div className="flex flex-col items-center gap-s4 landscape:col-start-2 landscape:row-start-3">
            {qr.number !== undefined && (
              <p className="flex items-center gap-s2">
                {qr.number.label}
                <span className="font-bold tabular-nums">{qr.number.value}</span>
              </p>
            )}
            <Dialog.Description className="max-w-[22rem] text-balance">{qr.scan.brightness}</Dialog.Description>
            <Dialog.Close className="inline-flex h-control cursor-pointer items-center justify-center rounded-chip border-2 border-scan-ink px-s5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-scan-ink">{strings.shell.close}</Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The tier half of the card: the badge over the name. It opens nothing (the
 * cashback's info button opens the tiers); it spans the card's two rows
 * (subgrid), so the name keeps the amount's baseline.
 */
function TierFace({ tier }: { readonly tier: TierView | null }) {
  return (
    <div className="col-start-1 row-span-2 row-start-1 grid min-w-0 grid-rows-subgrid items-center justify-items-center gap-y-s2">
      <span className="flex h-[4.5rem] items-center justify-center" data-testid="tier-card">
        {tier?.badgeUrl != null ? (
          <img className="size-[4.5rem] object-contain" src={tier.badgeUrl} alt="" />
        ) : (
          tier !== null && (
            <span className="flex size-[4.5rem] items-center justify-center rounded-full bg-brand-soft text-brand" data-testid="tier-glyph">
              <Award className="size-[2.5rem]" weight="duotone" aria-hidden="true" />
            </span>
          )
        )}
      </span>
      <span className="max-w-full self-baseline justify-self-center truncate text-[1.25rem] leading-[1.2] font-extrabold text-ink" data-testid="tier-name">
        {tier !== null && <span className="sr-only">{`${tier.label}: `}</span>}
        {tier?.name ?? ' '}
      </span>
    </div>
  );
}

/** Where the info button sits on the cashback, and its look. */
const INFO_PLACE = 'absolute -top-s2 -right-s2 flex size-s6 items-center justify-center rounded-chip text-muted';
const INFO_LIVE = 'cursor-pointer before:absolute before:-inset-s2 hover:bg-sunk focus-visible:outline-2 focus-visible:outline-brand';

/**
 * A small round info button at the cashback's top right, which opens its
 * sheet: the group's cashback terms in short, in a bubble hanging from the
 * button, or the tiers, from the bottom of the screen. Disabled while the
 * sheet is read.
 */
function InfoButton({ label, sheet, iconUrl }: { readonly label: string; readonly sheet: CashbackSheet | null; readonly iconUrl: string | null }) {
  const icon = iconUrl === null ? <Info className="size-icon" aria-hidden="true" data-testid="cashback-info-icon" /> : <img className="size-[1.75rem] object-contain" src={iconUrl} alt="" data-testid="cashback-info-icon" />;
  if (sheet === null)
    return (
      <button type="button" aria-label={label} disabled className={INFO_PLACE}>
        {icon}
      </button>
    );
  if (sheet.kind === 'terms') return <TermsPopover label={label} terms={sheet.terms} icon={icon} />;
  const { tiers } = sheet;
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button type="button" aria-label={label} className={cn(INFO_PLACE, INFO_LIVE)}>
          {icon}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-overlay data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in motion-reduce:animate-none" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-[30rem] flex-col rounded-t-[1.5rem] bg-surface pb-[max(1rem,env(safe-area-inset-bottom))] font-sans text-body text-ink shadow-float outline-none data-[state=closed]:animate-rise-out data-[state=open]:animate-rise-in motion-reduce:animate-none"
          data-testid="tier-sheet"
        >
          <span className="mx-auto mt-s2 h-[0.25rem] w-[2.5rem] shrink-0 rounded-chip bg-line-strong" aria-hidden="true" />
          <div className="flex shrink-0 items-start justify-between gap-s3 px-s5 pt-s3">
            <div className="flex min-w-0 flex-col gap-s1">
              <Dialog.Title className="text-heading font-extrabold">{tiers.title}</Dialog.Title>
              <p className="text-caption text-ink-2">{tiers.lead}</p>
            </div>
            <Dialog.Close aria-label={tiers.closeLabel} className="inline-flex size-control shrink-0 cursor-pointer items-center justify-center rounded-chip bg-sunk text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand [&_svg]:size-icon">
              <X aria-hidden="true" />
            </Dialog.Close>
          </div>
          <TiersBody tiers={tiers} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The bubble's pointer, in px: its tip touches the icon's bottom edge. */
const TIP = { width: 18, height: 12 } as const;
/** How far the bubble runs past the icon's right edge, and how near a screen edge it may come, in px. */
const BUBBLE = { past: 20, edge: 12 } as const;

/**
 * Open or closed, with the phone's back button closing it: opening adds a
 * step to the browser's history, and closing any other way takes it back
 * off, so Back never leaves the page while this is open and never needs two
 * presses after.
 */
function useOpenWithBack(): readonly [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  const step = useId();
  useEffect(() => {
    if (!open) return;
    const shut = () => {
      setOpen(false);
    };
    window.addEventListener('popstate', shut);
    return () => {
      window.removeEventListener('popstate', shut);
    };
  }, [open]);
  const holds = () => (history.state as { readonly layer?: unknown } | null)?.layer === step;
  const change = (next: boolean) => {
    if (next && !holds()) history.pushState({ layer: step }, '');
    if (!next && holds()) history.back();
    setOpen(next);
  };
  return [open, change];
}

/**
 * The cashback's info button with the group's cashback terms in short: a
 * white bubble that grows out of the button and hangs from it, its pointer's
 * tip on the icon's bottom edge, over a lightly dimmed page, the button
 * dimmed with it. It closes on its X, a tap outside, Escape and the
 * phone's back button, and shrinks back into the button.
 */
function TermsPopover({ label, terms, icon }: { readonly label: string; readonly terms: CashbackTermsView; readonly icon: ReactNode }) {
  const [open, setOpen] = useOpenWithBack();
  const title = useId();
  // The full terms take this page's added history step, so one Back from them is this page again.
  const toTerms = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    location.replace(terms.more.href);
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen} modal>
      {/* Always there, so it fades both ways; over the whole page, the button included. */}
      <span className={cn('pointer-events-none fixed inset-0 z-40 bg-overlay-light transition-opacity duration-[180ms] ease-out motion-reduce:transition-none', open ? 'opacity-100' : 'opacity-0')} aria-hidden="true" data-testid="terms-popover-dim" />
      <Popover.Trigger asChild>
        <button type="button" aria-label={label} className={cn(INFO_PLACE, INFO_LIVE)}>
          <Popover.Anchor asChild>{icon}</Popover.Anchor>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={0}
          alignOffset={-BUBBLE.past}
          arrowPadding={TIP.width}
          collisionPadding={BUBBLE.edge}
          aria-labelledby={title}
          className="z-50 flex w-[min(18.75rem,calc(100vw-1.5rem))] origin-(--radix-popover-content-transform-origin) flex-col gap-s3 rounded-[1.125rem] bg-surface p-s4 font-sans text-body text-ink shadow-bubble outline-none data-[state=closed]:animate-grow-out data-[state=open]:animate-grow-in motion-reduce:data-[state=closed]:animate-fade-out motion-reduce:data-[state=open]:animate-fade-in"
          data-testid="terms-popover"
        >
          <div className="flex items-center justify-between gap-s3">
            <h2 id={title} className="min-w-0 text-[1.0625rem] leading-[1.2] font-extrabold break-words">
              {terms.title}
            </h2>
            <Popover.Close aria-label={terms.closeLabel} className="relative -my-s1 -me-s1 inline-flex size-s6 shrink-0 cursor-pointer items-center justify-center rounded-chip text-muted before:absolute before:-inset-s1 hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-brand [&_svg]:size-icon">
              <X aria-hidden="true" />
            </Popover.Close>
          </div>
          <ul className="flex flex-col gap-[0.375rem]">
            {terms.lines.map((line, at) => (
              <li key={at} className="flex items-start gap-s2 text-[0.9375rem] leading-[1.35]" data-testid="terms-summary-line">
                <span className="mt-[0.4375rem] size-[0.375rem] shrink-0 rounded-chip bg-brand" aria-hidden="true" />
                <span className="min-w-0 text-pretty break-words">
                  <RichText line={line} />
                </span>
              </li>
            ))}
          </ul>
          <a href={terms.more.href} onClick={toTerms} className="inline-flex items-center gap-s1 self-start text-[0.9375rem] leading-[1.35] font-bold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-brand [&_svg]:size-icon">
            {terms.more.label}
            <ArrowRight aria-hidden="true" />
          </a>
          <Popover.Arrow width={TIP.width} height={TIP.height} className="fill-surface" data-testid="terms-popover-tip" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The tiers: each tier's badge, name, the spend that reaches it and its cashback rate, the member's own marked, how it works, and an example at their tier. */
function TiersBody({ tiers }: { readonly tiers: TierDetailsView }) {
  return (
    <div className="flex min-h-0 flex-col gap-s4 overflow-y-auto overscroll-contain px-s5 pt-s4">
      <ol className="flex flex-col gap-s2">
        {tiers.tiers.map((row, rank) => (
          <li key={rank} className={cn('flex items-center gap-s3 rounded-[1rem] border p-s3', row.current ? 'border-brand bg-brand-soft' : 'border-transparent')} data-testid="tier-row" aria-current={row.current ? 'true' : undefined}>
            <span className="flex size-[3.5rem] shrink-0 items-center justify-center">{row.badgeUrl !== null && <img className="size-[3.5rem] object-contain" src={row.badgeUrl} alt="" />}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              {/* The name is never cut: when the row is too narrow for it and the mark, the mark drops under it. */}
              <span className="flex flex-wrap items-center gap-x-s2 gap-y-s1 font-bold">
                <span className="min-w-0 break-words" data-testid="tier-row-name">
                  {row.name}
                </span>
                {row.current && <span className="inline-flex h-s5 shrink-0 items-center rounded-chip bg-brand-field px-s2 text-caption font-bold text-on-brand uppercase">{tiers.currentLabel}</span>}
              </span>
              <span className="text-caption text-ink-2">{row.reach}</span>
            </span>
            {row.rate !== null && (
              <span className="flex shrink-0 flex-col items-end" data-testid="tier-rate">
                <span className="text-[1.25rem] leading-[1.2] font-extrabold text-ok tabular-nums">{row.rate.value}</span>
                <span className="text-caption text-ink-2">{row.rate.label}</span>
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-s1 rounded-[1rem] bg-sunk p-s4 text-caption" data-testid="tier-how">
        <p className="font-bold text-ink">{tiers.how.title}</p>
        <ol className="list-decimal ps-s4 text-ink-2">
          {tiers.how.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </div>
      {tiers.example !== null && (
        // keep-all: Chinese breaks only at its spaces and punctuation, so 现金回馈 stays whole.
        <p className="text-caption break-keep text-ink-2" data-testid="tier-example">
          {tiers.example}
        </p>
      )}
    </div>
  );
}

/** A line as the group wrote it: its bold runs bold, the rest plain. */
export function RichText({ line }: { readonly line: RichLine }) {
  return (
    <>
      {line.map((run, at) => (run.bold ? <strong key={at} className="font-bold">{run.text}</strong> : <Fragment key={at}>{run.text}</Fragment>))}
    </>
  );
}

/** Numbered points, each one's number hanging beside its text, like the clauses of terms and conditions. */
export function NumberedList({ items }: { readonly items: readonly ReactNode[] }) {
  return (
    <ol className="flex list-decimal flex-col gap-s3 ps-s5 text-body text-ink marker:font-bold marker:text-ink-2">
      {items.map((item, at) => (
        <li key={at} className="ps-s1 text-pretty break-words">
          {item}
        </li>
      ))}
    </ol>
  );
}

/** Where a ticket's tile is coloured: the brand's soft red for a free item or grams, the soft green for money off. */
export type TicketTone = 'free' | 'off';

/** A voucher as a row on a white card: a ticket on a coloured tile (its offer's picture, when it has one), its name, when it is good until, its rules, and where it came from on a small label. */
export function TicketRow({ title, when, rules, source, tone, label, ended, details, image, testId }: { readonly title: string; /** When it can be used from and until. */ readonly when: string; /** The days, hours and rules it holds to, on one line. */ readonly rules: string; readonly source: string; readonly tone: TicketTone; readonly label: string; readonly ended?: string; /** Its terms and conditions, folded under it. */ readonly details?: { readonly summary: string; readonly lines: readonly string[] }; /** The offer's picture, shown on the tile in place of the ticket (the title says it). */ readonly image?: string; readonly testId?: string }) {
  return (
    <article className="flex items-start gap-[0.875rem] rounded-card bg-surface px-s4 py-[0.875rem] shadow-float" aria-label={label} data-testid={testId}>
      {image !== undefined ? (
        <span className="size-s7 shrink-0 overflow-hidden rounded-[0.875rem] bg-sunk" aria-hidden="true">
          <img src={image} alt="" className={cn('size-full object-cover', ended !== undefined && 'opacity-50 grayscale')} data-testid="voucher-image" />
        </span>
      ) : (
        <span className={cn('flex size-s7 shrink-0 items-center justify-center rounded-[0.875rem]', ended !== undefined ? 'bg-sunk text-muted' : tone === 'free' ? 'bg-brand-soft text-brand-field' : 'bg-ok-soft text-ok')} aria-hidden="true">
          <TicketPercent className="size-s5" />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start">
        <Heading level={useLevel()} className={cn('text-body font-bold', ended !== undefined ? 'text-ink-2' : 'text-ink')}>
          {title}
        </Heading>
        <p className="mt-[0.1875rem] text-caption text-muted">{when}</p>
        <p className="text-caption text-muted">{rules}</p>
        <p className="mt-[0.375rem] rounded-[0.375rem] bg-sunk px-s2 py-[0.125rem] text-caption text-ink-2">{ended === undefined ? source : `${ended} · ${source}`}</p>
        {details !== undefined && (
          <div className="mt-s2 text-caption">
            <Disclosure summary={details.summary} lines={details.lines} />
          </div>
        )}
      </div>
    </article>
  );
}

/** The invite: a dark card with a gift, a line that sells it, the button that opens the panel to share, and how many friends joined; given the group's art, that art instead fills a card of fixed height behind its own headline, the button and the count. */
export function InviteCard({ title, lead, action, count, countTestId, panel, art }: { readonly title: string; readonly lead: string; readonly action: string; readonly count: string; readonly countTestId?: string; readonly panel: { readonly title: string; readonly children: ReactNode }; readonly art?: { readonly url: string; readonly title: string } }) {
  const dialog = (trigger: ReactNode) => (
    <UiDialog>
      <UiDialogTrigger asChild>{trigger}</UiDialogTrigger>
      <UiDialogContent title={panel.title} closeLabel={strings.shell.close}>
        {panel.children}
      </UiDialogContent>
    </UiDialog>
  );
  // The group's art behind the words: the picture fills a card of fixed height (cover, held at its left, where the art's subject stands), its own headline on the right 40%.
  // The headline keeps CJK words whole (keep-all): Chinese breaks only at its spaces and punctuation, never inside 一起; Latin text breaks as before.
  if (art !== undefined)
    return (
      <section className="relative h-[11.0625rem] overflow-hidden rounded-card bg-brand text-on-brand" data-testid="invite-art-card">
        <img src={art.url} alt="" className="absolute inset-0 size-full object-cover object-left" draggable={false} />
        <div className="absolute top-s4 right-s2 left-[60%]">
          <Heading level={useLevel()} className="mb-[0.75rem] font-brand text-[1.0625rem] leading-[1.1] font-extrabold break-keep text-shadow-art">
            {art.title}
          </Heading>
          {dialog(
            <button type="button" className="inline-flex cursor-pointer items-center gap-[0.125rem] rounded-chip bg-surface px-[0.75rem] py-s2 font-brand text-[0.8125rem] leading-none font-bold whitespace-nowrap text-ink hover:bg-sunk focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-on-brand">
              {action}
              <ArrowRight className="size-[0.875rem]" weight="bold" aria-hidden="true" />
            </button>,
          )}
        </div>
        {/* Each "N label" stays on one line (CJK would break between any two characters); a long count wraps only at its dots. */}
        <span className="absolute right-[0.375rem] bottom-[0.75rem] left-[60%] text-[0.71875rem] text-on-brand/85" data-testid={countTestId}>
          {count.split(' · ').map((unit, i) => (
            <Fragment key={unit}>
              {i > 0 && ' · '}
              <span className="whitespace-nowrap">{unit}</span>
            </Fragment>
          ))}
        </span>
      </section>
    );
  return (
    <section className="relative overflow-hidden rounded-card bg-ink p-[1.125rem] text-on-brand">
      <span className="pointer-events-none absolute -top-[2.5rem] -right-[2.5rem] size-[10rem] rounded-chip bg-[radial-gradient(circle,var(--glow-brand),transparent_70%)]" aria-hidden="true" />
      <span className="absolute top-[1.125rem] right-[1.125rem] flex size-[2.75rem] items-center justify-center rounded-[0.75rem] bg-on-brand/10" aria-hidden="true">
        <Gift className="size-[1.375rem]" />
      </span>
      <Heading level={useLevel()} className="relative pr-s8 text-[1.0625rem] leading-[1.3] font-bold">
        {title}
      </Heading>
      <p className="relative mt-[0.375rem] mb-[0.875rem] max-w-[15rem] text-caption text-pretty text-on-brand/85">{lead}</p>
      <div className="relative flex flex-wrap items-center gap-x-s3 gap-y-s2">
        {dialog(
          <button type="button" className="inline-flex h-control cursor-pointer items-center gap-[0.375rem] rounded-chip bg-surface px-s4 text-body font-bold text-ink hover:bg-sunk focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-on-brand">
            {action}
            <ArrowRight className="size-[0.875rem]" weight="bold" aria-hidden="true" />
          </button>,
        )}
        <span className="text-caption text-on-brand/70" data-testid={countTestId}>
          {count}
        </span>
      </div>
    </section>
  );
}

/** Rows on one white card, a line between them. */
export function ListCard({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-col divide-y divide-line rounded-card bg-surface shadow-float">
      {children}
    </nav>
  );
}

/** A row of a ListCard: its icon on a tile, title and a quiet word at the end; `soon` shown, not built yet; `panel` opens in a dialog. */
export function ListRow({ icon, iconUrl, title, aside, asideTestId, soon = false, panel }: { readonly icon: RowIcon; /** A picture in the icon's place, in its box (the group's own, like a medal for the store); null while the page has not read whether there is one, an empty box. */ readonly iconUrl?: string | null | undefined; readonly title: string; readonly aside?: string; readonly asideTestId?: string; readonly soon?: boolean; readonly panel?: { readonly title: string; readonly children: ReactNode } }) {
  const Icon = ROW_ICONS[icon];
  const head = (
    <>
      {typeof iconUrl === 'string' ? (
        <img className="size-[2.5rem] shrink-0 object-contain" src={iconUrl} alt="" data-testid="row-picture" />
      ) : (
        <span className="flex size-[2.5rem] shrink-0 items-center justify-center rounded-[0.75rem] bg-sunk text-ink-2" aria-hidden="true">
          {iconUrl === undefined && <Icon className="size-icon" />}
        </span>
      )}
      {/* The quiet word sits at the end of the title's line, and drops under the title when the row is too narrow for both. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-s3">
        <span className="font-semibold whitespace-nowrap text-ink">{title}</span>
        {!soon && aside !== undefined && (
          <span className="text-caption whitespace-nowrap text-muted" data-testid={asideTestId}>
            {aside}
          </span>
        )}
      </span>
      {soon && (
        <UiBadge tone="neutral" className="h-auto px-[0.625rem] py-s2">
          {strings.shell.soon}
        </UiBadge>
      )}
    </>
  );
  if (soon || panel === undefined)
    return (
      <div className="flex min-h-[4.25rem] items-center gap-[0.875rem] px-s4" aria-disabled={soon || undefined}>
        {head}
      </div>
    );
  return (
    <UiDialog>
      <UiDialogTrigger asChild>
        <button type="button" className="flex min-h-[4.25rem] w-full cursor-pointer items-center gap-[0.875rem] px-s4 text-left first:rounded-t-card last:rounded-b-card hover:bg-ground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
          {head}
        </button>
      </UiDialogTrigger>
      <UiDialogContent title={panel.title} closeLabel={strings.shell.close}>
        {panel.children}
      </UiDialogContent>
    </UiDialog>
  );
}

/** Words that act, in a sentence ("Change the number"): a button drawn as a link. */
export function InlineAction({ onClick, children }: { readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" className="relative cursor-pointer font-semibold text-brand underline underline-offset-2 before:absolute before:-inset-x-s1 before:-inset-y-[0.875rem] hover:text-brand-press focus-visible:outline-2 focus-visible:outline-brand" onClick={onClick}>
      {children}
    </button>
  );
}
