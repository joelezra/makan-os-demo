import { Award, Building2, ChartColumn, ChefHat, Ellipsis, House, Images, LogOut, Megaphone, Menu, PackageX, ScanLine, Settings, Soup, Sparkles, TabletSmartphone, TicketPercent, TriangleAlert, Users, AddressBook, AirplaneTilt, Books, CalendarBlank, CalendarCheck, ClipboardText, Clock, Coins, CookingPot, CreditCard, EnvelopeSimple, Faders, GameController, Globe, HandCoins, IdentificationBadge, IdentificationCard, Invoice, ListBullets, MapPin, NotePencil, Package, ReceiptX, SealCheck, ShoppingCart, SlidersHorizontal, Stack, Star, Timer, Trash, Tray, TrayArrowDown, Trophy, Truck, UsersThree, Wallet, type Glyph } from './glyphs.tsx';
import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { runsFeature, signOut, type SignedIn } from './api.ts';
import { FaceMark, ProductMark, type Face } from './brand.tsx';
import { useGroupFace } from './group-face.tsx';
import { mayLeave, navigate, useAddress } from './router.ts';
import { LanguageMenu } from './language.tsx';
import { grouped, SECTIONS, sectionOf, type SectionId } from './nav-sections.ts';
import { useFrame, type ScreenKind } from './scope.ts';
import type { NavEntry, NavIcon } from './routes.tsx';
import { strings } from './strings.ts';
import { UiAvatar } from './ui/avatar.tsx';
import { UiBadge } from './ui/badge.tsx';
import { UiButton } from './ui/button.tsx';
import { UiChevron } from './ui/chevron.tsx';
import { cn } from './ui/cn.ts';
import { UiMenu, UiMenuContent, UiMenuItem, UiMenuLabel, UiMenuSeparator, UiMenuTrigger } from './ui/dropdown-menu.tsx';
import { UiSheet, UiSheetContent } from './ui/sheet.tsx';

/**
 * The frame of every staff page, laid out as a CRM is: the sidebar of
 * modules on the left (a drawer behind a menu button under 1024 px, a tab
 * bar of the built ones on a phone), the top bar (ask or search, the
 * brand, who is signed in), the page, and the dark status bar at the foot.
 *
 * The built modules are the features' staff pages (their NavDecl, composed
 * by the shell into NavProvider); the rest are the shell's own list of what
 * is not built yet, drawn muted with "Soon" and not reachable.
 */

const ICONS = {
  home: House,
  people: Users,
  tiers: Award,
  scan: ScanLine,
  megaphone: Megaphone,
  ticket: TicketPercent,
  kiosk: TabletSmartphone,
  menu: Soup,
  'sold-out': PackageX,
  kitchen: ChefHat,
  alert: TriangleAlert,
  chart: ChartColumn,
  settings: Settings,
  pictures: Images,
  building: Building2,
  'id-card': IdentificationCard,
  'game-controller': GameController,
  trophy: Trophy,
  'users-three': UsersThree,
  package: Package,
  truck: Truck,
  'map-pin': MapPin,
  'cooking-pot': CookingPot,
  coins: Coins,
  'calendar-check': CalendarCheck,
  books: Books,
  'tray-arrow-down': TrayArrowDown,
  stack: Stack,
  trash: Trash,
  'seal-check': SealCheck,
  clipboard: ClipboardText,
  tray: Tray,
  'list-bullets': ListBullets,
  cart: ShoppingCart,
  globe: Globe,
  'credit-card': CreditCard,
  sliders: SlidersHorizontal,
  'receipt-x': ReceiptX,
  'note-pencil': NotePencil,
  'id-badge': IdentificationBadge,
  invoice: Invoice,
  'address-book': AddressBook,
  faders: Faders,
  envelope: EnvelopeSimple,
  'hand-coins': HandCoins,
  star: Star,
  wallet: Wallet,
  calendar: CalendarBlank,
  clock: Clock,
  airplane: AirplaneTilt,
  timer: Timer,
} as const satisfies Record<NavIcon, Glyph>;

/** The modules not built yet, by the rank a feature's NavDecl sits against. Settings is pinned at the foot. */
const SOON: readonly {
  readonly label: string;
  readonly icon: NavIcon;
  readonly rank: number;
}[] = [
  { label: strings.shell.reports, icon: 'chart', rank: 70 },
];
const PINNED = { label: strings.shell.settings, icon: 'settings' } as const;

const NavContext = createContext<readonly NavEntry[]>([]);

/** The shell hands the features' composed menu entries to every page under it. */
export function NavProvider({ entries, children }: { readonly entries: readonly NavEntry[]; readonly children: ReactNode }) {
  return <NavContext.Provider value={entries}>{children}</NavContext.Provider>;
}

/** What a page under StaffLayout tells the frame it is drawn in: who and where, and its kind of screen. */
export interface FramedPage {
  readonly staff: StaffContext;
  readonly kind: ScreenKind;
}

/** Under StaffLayout, how a page tells the frame what it is (Screen does); null outside one, where a Screen draws its own frame. */
export const FrameSlot = createContext<((page: FramedPage) => void) | null>(null);

/** The page area of the staff frame: a reading column, or the frame's full width for a screen of records. Its end keeps free the room of the dock's tab (kit.css), on a page that has one. */
export const pageArea = (wide: boolean) => `flex w-full flex-col gap-s5 pt-s5 pr-page-end pb-s7 pl-s4 tablet:px-s6 tablet:pt-s6 ${wide ? 'max-w-page-wide' : 'max-w-page'}`;

/** Who and where: the page's group, the signed-in staff (null while read), and what a tap on the current entry does (a page back to its start). The frame reads the group's face itself (kit/group-face.tsx). */
export interface StaffContext {
  readonly groupId: string;
  readonly who: SignedIn | null;
  /** The outlet this device works at, when the page knows one (a station's, or the group's only outlet). */
  readonly outlet?: string | null;
  readonly onCurrent?: () => void;
}

type Item =
  | {
      readonly kind: 'built';
      readonly label: string;
      readonly icon: NavIcon;
      readonly rank: number;
      readonly href: string;
      /** The feature the page is of, when the shell was told: where the menu files it when its path is not listed (nav-sections.ts). */
      readonly feature?: string;
      /** The page is this entry's or one under it: the entry is marked. */
      readonly current: boolean;
      /** The page is this entry's own: a tap runs the page's `onCurrent`, not a move. */
      readonly exact: boolean;
      readonly count: string | null;
    }
  | {
      readonly kind: 'soon';
      readonly label: string;
      readonly icon: NavIcon;
      readonly rank: number;
    };

/** The entries' figures, by group and path: read once a session, so moving between pages does not read them again. */
const counted = new Map<string, string | null>();

function useCounts(entries: readonly NavEntry[], groupId: string, signedIn: boolean): ReadonlyMap<string, string | null> {
  const [, setRead] = useState(0);
  useEffect(() => {
    if (!signedIn) return;
    for (const entry of entries) {
      const key = `${groupId} ${entry.path}`;
      if (entry.count === undefined || counted.has(key)) continue;
      counted.set(key, null);
      void entry.count(groupId).then(
        (count) => {
          counted.set(key, count);
          setRead((n) => n + 1);
        },
        () => undefined,
      );
    }
  }, [entries, groupId, signedIn]);
  return new Map(entries.map((entry) => [entry.path, counted.get(`${groupId} ${entry.path}`) ?? null]));
}

function useItems(staff: StaffContext): readonly Item[] {
  const all = useContext(NavContext);
  const entries = useMemo(() => all.filter((entry) => runsFeature(staff.who, entry.feature)), [all, staff.who]);
  const counts = useCounts(entries, staff.groupId, staff.who !== null);
  const { path } = useAddress();
  const here = path.replace(/\/$/, '').toLowerCase();
  const shown = entries.filter((entry) => entry.shows === undefined || (staff.who !== null && entry.shows(staff.who)));
  // A page under an entry (the kitchen's tabs under Kitchen, /kitchen/settings) marks it too: the entry whose path holds the page's most closely.
  const under = (href: string) => here === href.toLowerCase() || here.startsWith(`${href.toLowerCase()}/`);
  const current = shown.filter((entry) => under(entry.path)).reduce<string | null>((best, entry) => (best === null || entry.path.length > best.length ? entry.path : best), null);
  const built = shown
    .map((entry) => {
      const href = entry.path;
      return {
        kind: 'built' as const,
        label: entry.label,
        icon: entry.icon,
        rank: entry.rank,
        href,
        ...(entry.feature !== undefined && { feature: entry.feature }),
        current: href === current,
        exact: here === href.toLowerCase(),
        count: counts.get(entry.path) ?? null,
      };
    });
  return [...built, ...SOON.map((soon) => ({ kind: 'soon' as const, ...soon }))].sort((a, b) => a.rank - b.rank);
}

/** Moves in place on a plain click (a new tab with a modifier key); the current entry runs `onCurrent` instead. */
function follow(event: MouseEvent<HTMLAnchorElement>, href: string, current: boolean, onCurrent: (() => void) | undefined, after?: () => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  if (current && onCurrent !== undefined) {
    if (mayLeave()) onCurrent();
  }
  else if (!current) navigate(href);
  after?.();
}

const ITEM = 'relative flex min-h-control items-center gap-s3 rounded-control px-s3 text-body font-medium [&_svg]:size-icon [&_svg]:shrink-0';

function NavLine({ item, onCurrent, after }: { readonly item: Item; readonly onCurrent: (() => void) | undefined; readonly after?: () => void }) {
  const Icon = ICONS[item.icon];
  if (item.kind === 'soon')
    return (
      <li>
        <span aria-disabled="true" className={cn(ITEM, 'cursor-default text-muted')}>
          <Icon aria-hidden="true" className="opacity-70" />
          <span className="flex-1">{item.label}</span>
          <UiBadge tone="soon">{strings.shell.soon}</UiBadge>
        </span>
      </li>
    );
  return (
    <li>
      <a
        href={item.href}
        aria-current={item.current ? 'page' : undefined}
        className={cn(
          ITEM,
          'text-ink-2 hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand',
          'aria-[current=page]:bg-brand-soft aria-[current=page]:font-semibold aria-[current=page]:text-brand aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-s2 aria-[current=page]:before:-left-s3 aria-[current=page]:before:w-s1 aria-[current=page]:before:rounded-r-chip aria-[current=page]:before:bg-brand-field',
        )}
        onClick={(event) => {
          follow(event, item.href, item.exact, onCurrent, after);
        }}
      >
        <Icon aria-hidden="true" />
        <span className="flex-1">{item.label}</span>
        {item.count !== null && <span className="text-caption font-medium text-muted tabular-nums">{item.count}</span>}
      </a>
    </li>
  );
}

/** Which sections are open: the sidebar and the phone's drawer share it, and it outlasts a reload in the tab (sessionStorage). */
const OPEN_KEY = 'makan.menu.open';
let openSections: ReadonlySet<SectionId> | null = null;

function initialOpen(): ReadonlySet<SectionId> {
  if (openSections !== null) return openSections;
  let kept: readonly string[] | null = null;
  try {
    const raw = sessionStorage.getItem(OPEN_KEY);
    kept = raw === null ? null : (JSON.parse(raw) as readonly string[]);
  } catch {
    kept = null;
  }
  openSections = new Set(kept === null ? SECTIONS.filter((section) => section.openAtFirst === true).map((section) => section.id) : SECTIONS.map((section) => section.id).filter((id) => kept.includes(id)));
  return openSections;
}

function keepOpen(next: ReadonlySet<SectionId>) {
  openSections = next;
  try {
    sessionStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
  } catch {
    // A browser that keeps nothing keeps the sections open for this page's life only.
  }
}

/** The open sections; the section of the page shown is opened whenever the page moves into it, and stays open until folded. */
function useOpenSections(currentSection: SectionId | null): readonly [ReadonlySet<SectionId>, (id: SectionId) => void] {
  const [open, setOpen] = useState<ReadonlySet<SectionId>>(() => {
    const first = initialOpen();
    if (currentSection === null || first.has(currentSection)) return first;
    const next = new Set(first).add(currentSection);
    keepOpen(next);
    return next;
  });
  useEffect(() => {
    if (currentSection === null) return;
    setOpen((last) => {
      if (last.has(currentSection)) return last;
      const next = new Set(last).add(currentSection);
      keepOpen(next);
      return next;
    });
  }, [currentSection]);
  const toggle = (id: SectionId) => {
    setOpen((last) => {
      const next = new Set(last);
      if (!next.delete(id)) next.add(id);
      keepOpen(next);
      return next;
    });
  };
  return [open, toggle];
}

const placed = (item: Item) => (item.kind === 'built' ? { path: item.href, icon: item.icon, ...(item.feature !== undefined && { feature: item.feature }) } : { icon: item.icon });

/** One app's pages under a button that folds them away; folded, it still shows that it holds the page shown. */
function NavSection({ label, items, open, onToggle, onCurrent, after }: { readonly label: string; readonly items: readonly Item[]; readonly open: boolean; readonly onToggle: () => void; readonly onCurrent: (() => void) | undefined; readonly after?: () => void }) {
  const list = useId();
  const holdsCurrent = items.some((item) => item.kind === 'built' && item.current);
  return (
    <li className="flex flex-col gap-s1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        className={cn(
          'flex min-h-control w-full cursor-pointer items-center gap-s2 rounded-control px-s3 text-left text-caption font-semibold tracking-wide text-muted uppercase',
          'hover:bg-sunk hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand',
          holdsCurrent && !open && 'text-brand',
        )}
        onClick={onToggle}
      >
        <span className="flex-1">{label}</span>
        <UiChevron className={cn('transition-transform motion-reduce:transition-none', !open && '-rotate-90')} />
      </button>
      <ul id={list} hidden={!open} className="flex flex-col gap-s1">
        {items.map((item) => (
          <NavLine key={item.label} item={item} onCurrent={onCurrent} {...(after !== undefined && { after })} />
        ))}
      </ul>
    </li>
  );
}

/** Home, then the modules by section (nav-sections.ts), each folding away, then Settings at the foot. */
function NavList({ staff, after }: { readonly staff: StaffContext; readonly after?: () => void }) {
  const items = useItems(staff);
  const { top, sections } = useMemo(() => grouped(items, placed), [items]);
  const shown = items.find((item) => item.kind === 'built' && item.current);
  const where = shown === undefined ? null : sectionOf(placed(shown));
  const [open, toggle] = useOpenSections(where === null || where === 'top' ? null : where);
  return (
    <nav data-density="calm" aria-label={strings.shell.menu} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-s3 py-s4">
      <ul className="flex flex-col gap-s1">
        {top.map((item) => (
          <NavLine key={item.label} item={item} onCurrent={staff.onCurrent} {...(after !== undefined && { after })} />
        ))}
        {sections.map(({ section, items: inSection }) => (
          <NavSection
            key={section.id}
            label={section.label}
            items={inSection}
            open={open.has(section.id)}
            onToggle={() => {
              toggle(section.id);
            }}
            onCurrent={staff.onCurrent}
            {...(after !== undefined && { after })}
          />
        ))}
      </ul>
      <ul className="mt-auto flex flex-col gap-s1 border-t border-line pt-s3">
        <NavLine item={{ kind: 'soon', rank: Infinity, ...PINNED }} onCurrent={undefined} />
      </ul>
    </nav>
  );
}

/**
 * Whose command center it is: the group's logo alone when it set one (the
 * logo carries its name, so the name is not written again), else its tile
 * and wordmark; then the outlet. The height of the top bar so their lines
 * meet. The product's mark and name until the group is read.
 */
function SidebarHead({ group, outlet }: { readonly group: Face | null; readonly outlet: string | null | undefined }) {
  return (
    <div className="flex h-topbar shrink-0 items-center gap-s3 border-b border-line px-s5">
      {group === null ? (
        <>
          <ProductMark />
          <span className="text-strong font-bold">{strings.staff.product}</span>
        </>
      ) : group.logoUrl !== undefined ? (
        <span className="flex min-w-0 flex-col">
          <img className="h-s6 w-auto max-w-[10rem] shrink-0 object-contain object-left" src={group.logoUrl} alt={group.name} />
          {outlet != null && <span className="truncate text-caption font-semibold text-muted">{outlet}</span>}
        </span>
      ) : (
        <>
          <span aria-hidden="true" className="flex">
            <FaceMark face={group} tile />
          </span>
          <span className="flex min-w-0 flex-col">
            <span role="img" aria-label={group.name} className="min-w-0 truncate">
              <Wordmark face={group} />
            </span>
            {outlet != null && <span className="truncate text-caption font-semibold text-muted">{outlet}</span>}
          </span>
        </>
      )}
    </div>
  );
}

/** The group's or brand's name as its wordmark: Baloo 2, the first word in the wordmark's first ink and the rest in its second (Kampong Mala). */
export function Wordmark({ face }: { readonly face: Face }) {
  const [first = '', ...rest] = face.name.split(/\s+/).filter((word) => word !== '');
  return (
    <span className="font-brand text-strong leading-none font-extrabold whitespace-nowrap">
      <span className={rest.length === 0 ? 'text-wordmark-2' : 'text-wordmark-1'}>{first}</span>
      {rest.length > 0 && <span className="text-wordmark-2"> {rest.join(' ')}</span>}
    </span>
  );
}

function BrandChip({ face }: { readonly face: Face }) {
  return (
    <span className="inline-flex h-control max-w-[16rem] min-w-0 items-center gap-s2 overflow-hidden rounded-chip border border-line bg-surface px-s4" aria-label={face.name} role="img">
      {face.logoUrl !== undefined ? (
        <FaceMark face={face} />
      ) : (
        <span className="min-w-0 truncate">
          <Wordmark face={face} />
        </span>
      )}
    </span>
  );
}

/**
 * Text cut to its box's max-width with the ellipsis written into it, so the
 * box ends where the ellipsis does. CSS truncation alone keeps the box at its
 * max-width and leaves up to a glyph of space after the ellipsis, which
 * widens the gap to whatever follows. The font and the room are read from
 * the box's computed style, measured again once that font has loaded.
 */
function CutText({ text, className }: { readonly text: string; readonly className: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const style = getComputedStyle(element);
    const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    let live = true;
    const cut = () => {
      const room = Number.parseFloat(style.maxWidth);
      const pen = document.createElement('canvas').getContext('2d');
      if (!live || pen === null || Number.isNaN(room)) return;
      pen.font = font;
      if (pen.measureText(text).width <= room) {
        setShown(text);
        return;
      }
      let kept = 0;
      let over = text.length;
      while (over - kept > 1) {
        const middle = Math.floor((kept + over) / 2);
        if (pen.measureText(`${text.slice(0, middle)}…`).width <= room) kept = middle;
        else over = middle;
      }
      setShown(`${text.slice(0, kept)}…`);
    };
    cut();
    void document.fonts.load(font, text).then(cut);
    return () => {
      live = false;
    };
  }, [text]);
  return (
    <span ref={box} className={className}>
      {shown}
    </span>
  );
}

function AccountMenu({ who }: { readonly who: SignedIn }) {
  return (
    <UiMenu>
      <UiMenuTrigger asChild>
        <UiButton variant="ghost" size="compact" aria-label={`${strings.shell.account}: ${who.email}`}>
          <UiAvatar initials={who.email.slice(0, 2)} />
          <CutText text={who.email} className="hidden max-w-[14rem] truncate font-medium text-ink side:block" />
          {/* Where the email shows, the chevron's stroke starts a fifth of its box in (3 px), and the ellipsis's ink ends about 1 px before its box: pulled in 4 px, the ink keeps the button's 8 px gap. */}
          <UiChevron className="side:-ml-s1" />
        </UiButton>
      </UiMenuTrigger>
      <UiMenuContent>
        <UiMenuLabel>
          <span className="text-caption text-muted">{strings.shell.signedInAs}</span>
          <span className="truncate font-semibold">{who.email}</span>
        </UiMenuLabel>
        <UiMenuSeparator />
        <UiMenuItem
          onSelect={() => {
            void signOut().finally(() => {
              navigate('/sign-in', { replace: true });
            });
          }}
        >
          <LogOut aria-hidden="true" />
          {strings.staff.signOut}
        </UiMenuItem>
      </UiMenuContent>
    </UiMenu>
  );
}

/** The ask-or-search field, shown for where it will be, not yet working: an assistant needs a backend. */
function AskField() {
  return (
    <label className="relative hidden h-control max-w-[30rem] min-w-0 flex-1 items-center tablet:flex">
      <span className="sr-only">{strings.shell.askSoon}</span>
      <Sparkles aria-hidden="true" className="pointer-events-none absolute left-s3 size-icon text-muted" />
      <input disabled placeholder={strings.shell.ask} className="h-full w-full cursor-not-allowed rounded-control border border-line bg-sunk pr-[7.5rem] pl-s7 text-body text-ink placeholder:text-muted" />
      <span className="pointer-events-none absolute right-s2 flex items-center gap-s2">
        <kbd className="rounded-control border border-line bg-surface px-s2 py-s1 font-sans text-caption font-semibold text-muted">⌘K</kbd>
        <UiBadge tone="soon">{strings.shell.soon}</UiBadge>
      </span>
    </label>
  );
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => {
      setOnline(navigator.onLine);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

function StatusBar() {
  const online = useOnline();
  return (
    <footer data-density="calm" data-statusbar="" aria-label={strings.shell.status} className="fixed inset-x-0 bottom-0 z-30 flex h-statusbar items-center gap-s4 bg-status-ground px-s4 font-sans text-caption text-on-status print:hidden">
      <span className="flex items-center gap-s2" role="status">
        <span className={cn('size-s2 rounded-chip', online ? 'bg-ok' : 'bg-late')} aria-hidden="true" />
        {online ? strings.shell.online : strings.shell.offline}
      </span>
      <span className="h-s3 w-px bg-status-muted opacity-50" aria-hidden="true" />
      <span className="flex items-center gap-s2 text-status-muted" aria-disabled="true">
        {strings.shell.autoCount}
        <span aria-hidden="true">·</span>
        {strings.shell.soon}
      </span>
    </footer>
  );
}

/** The phone's tabs, by their entry's icon, in this order (Joel, 2026-11-29: four tabs and More); an entry the staff member does not see has no tab. */
const TABS: readonly NavIcon[] = ['home', 'kitchen', 'kiosk', 'people'];

/** The phone's tab bar: Home, Kitchen, Kiosk and Members, and More for the whole menu. A tab not built yet is drawn muted and goes nowhere, as in the menu. */
function TabBar({ staff, onMore }: { readonly staff: StaffContext; readonly onMore: () => void }) {
  const items = useItems(staff);
  const tabs = TABS.flatMap((icon) => items.filter((item) => item.icon === icon));
  const under = items.some((item) => item.kind === 'built' && item.current && !tabs.includes(item));
  // Equal shares, but never narrower than the tab's word.
  const TAB = 'flex min-w-max flex-1 flex-col items-center justify-center gap-s1 text-caption font-semibold [&_svg]:size-icon';
  return (
    <nav data-density="calm" data-tabbar="" data-glass="" aria-label={strings.shell.menu} className="fixed inset-x-0 bottom-statusbar z-30 flex h-tabbar border-t border-line bg-glass px-s2 tablet:hidden print:hidden">
      {tabs.map((item) => {
        const Icon = ICONS[item.icon];
        if (item.kind === 'soon')
          return (
            <span key={item.label} aria-disabled="true" className={cn(TAB, 'text-muted opacity-50')}>
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
            </span>
          );
        return (
          <a
            key={item.href}
            href={item.href}
            aria-current={item.current ? 'page' : undefined}
            className={cn(TAB, 'cursor-pointer text-muted aria-[current=page]:text-brand')}
            onClick={(event) => {
              follow(event, item.href, item.exact, staff.onCurrent);
            }}
          >
            <Icon aria-hidden="true" />
            <span>{item.label}</span>
          </a>
        );
      })}
      <button type="button" aria-current={under ? 'true' : undefined} className={cn(TAB, 'cursor-pointer text-muted aria-[current=true]:text-brand')} onClick={onMore}>
        <Ellipsis aria-hidden="true" />
        <span>{strings.shell.more}</span>
      </button>
    </nav>
  );
}

/** The frame around a staff page's content. StaffLayout holds it across the staff pages; a Screen given `staff` outside one draws its own. */
export function StaffFrame({ staff, kind = 'office', children }: { readonly staff: StaffContext; readonly kind?: ScreenKind; readonly children: ReactNode }) {
  useFrame(kind);
  const { path } = useAddress();
  const group = useGroupFace(staff.groupId, path);
  const [drawer, setDrawer] = useState(false);
  // A page moved to closes the drawer, and takes the focus off the menu entry that was tapped (a page that moves it to its title keeps it there).
  useEffect(() => {
    setDrawer(false);
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest('main') === null) focused.blur();
  }, [path]);
  return (
    <div data-staff-frame="" className="min-h-dvh bg-ground font-sans text-body text-ink antialiased side:grid side:grid-cols-[var(--spacing-sidebar)_minmax(0,1fr)]">
      <aside data-density="calm" data-glass="" className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-glass pb-statusbar side:flex print:hidden">
        <SidebarHead group={group} outlet={staff.outlet} />
        <NavList staff={staff} />
      </aside>
      <div className="flex min-h-dvh min-w-0 flex-col pb-[calc(var(--spacing-tabbar)+var(--spacing-statusbar))] tablet:pb-statusbar">
        <header data-density="calm" data-glass="" className="sticky top-0 z-20 flex h-topbar shrink-0 items-center gap-s3 border-b border-line bg-glass px-s4 tablet:px-s5 print:hidden">
          <span className="hidden tablet:flex side:hidden">
            <UiButton
              variant="ghost"
              size="icon"
              aria-label={strings.shell.openMenu}
              onClick={() => {
                setDrawer(true);
              }}
            >
              <Menu aria-hidden="true" />
            </UiButton>
          </span>
          <span className="flex items-center tablet:hidden">
            <ProductMark />
          </span>
          <AskField />
          <div className="ml-auto flex min-w-0 items-center gap-s2">
            {group !== null && (
              <span className="flex min-w-0 side:hidden">
                <BrandChip face={group} />
              </span>
            )}
            <LanguageMenu />
            {staff.who !== null && <AccountMenu who={staff.who} />}
          </div>
        </header>
        {children}
      </div>
      <TabBar
        staff={staff}
        onMore={() => {
          setDrawer(true);
        }}
      />
      <StatusBar />
      <UiSheet open={drawer} onOpenChange={setDrawer}>
        <UiSheetContent
          side="left"
          title={
            <>
              <ProductMark />
              <span className="text-strong font-bold">{strings.staff.product}</span>
            </>
          }
          closeLabel={strings.shell.close}
        >
          <NavList
            staff={staff}
            after={() => {
              setDrawer(false);
            }}
          />
        </UiSheetContent>
      </UiSheet>
    </div>
  );
}
