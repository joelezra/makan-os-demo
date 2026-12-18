import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ChevronLeft, ListChecks, MessageSquareText, Mic, Pause, Play, Square, SquareDashedMousePointer, Video, X, type Glyph } from './glyphs.tsx';
import type { Region } from './capture.ts';
import { useConfiguringVisit } from './configures.ts';
import { MORPH, THROW, Spring2D, project, reducedMotion, springEasing } from './motion.ts';
import './glass.css';

type Edge = 'left' | 'right' | 'top' | 'bottom';
interface Spot {
  readonly edge: Edge;
  readonly along: number;
}

const GAP = 12;
const DRAG_FROM = 6;
const DEFAULT_SPOT: Spot = { edge: 'right', along: 1 };

function readSpot(key: string): Spot {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Spot> | null;
    if (saved !== null && (saved.edge === 'left' || saved.edge === 'right' || saved.edge === 'top' || saved.edge === 'bottom') && typeof saved.along === 'number') return { edge: saved.edge, along: Math.min(1, Math.max(0, saved.along)) };
  } catch {
    // Storage may be off (a private window): the pill starts at its default spot.
  }
  return DEFAULT_SPOT;
}

function saveSpot(key: string, spot: Spot): void {
  try {
    localStorage.setItem(key, JSON.stringify(spot));
  } catch {
  }
}

/** The room the frame's foot bars on screen take (frame.tsx): from the window's foot to the top of the highest; none on a page without the frame. */
const footRoom = () =>
  Math.max(
    0,
    ...Array.from(document.querySelectorAll('[data-statusbar], [data-tabbar]'), (bar) => {
      const box = bar.getBoundingClientRect();
      return box.height > 0 ? innerHeight - box.top : 0;
    }),
  );

/** The room the page's own bar takes at the head, which the tab keeps clear of. */
const headRoom = () => Math.max(0, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0);

function bounds(size: { readonly width: number; readonly height: number }, head = 0) {
  return { minX: GAP, maxX: innerWidth - size.width - GAP, minY: GAP + head, maxY: innerHeight - size.height - GAP - footRoom() };
}

function pointOf(spot: Spot, size: { readonly width: number; readonly height: number }, head = 0): { readonly x: number; readonly y: number } {
  const b = bounds(size, head);
  const x = b.minX + (b.maxX - b.minX) * spot.along;
  const y = b.minY + (b.maxY - b.minY) * spot.along;
  switch (spot.edge) {
    case 'left':
      return { x: b.minX, y };
    case 'right':
      return { x: b.maxX, y };
    case 'top':
      return { x, y: b.minY };
    case 'bottom':
      return { x, y: b.maxY };
  }
}

function spotNear(x: number, y: number, size: { readonly width: number; readonly height: number }): Spot {
  const b = bounds(size);
  const cx = Math.min(b.maxX, Math.max(b.minX, x));
  const cy = Math.min(b.maxY, Math.max(b.minY, y));
  const distances: readonly [Edge, number][] = [
    ['left', x - b.minX],
    ['right', b.maxX - x],
    ['top', y - b.minY],
    ['bottom', b.maxY - y],
  ];
  const [edge] = distances.reduce((best, next) => (next[1] < best[1] ? next : best));
  const along = edge === 'left' || edge === 'right' ? (cy - b.minY) / Math.max(1, b.maxY - b.minY) : (cx - b.minX) / Math.max(1, b.maxX - b.minX);
  return { edge, along: Math.min(1, Math.max(0, along)) };
}

const sideOf = (spot: Spot): 'start' | 'end' => (spot.edge === 'right' || ((spot.edge === 'top' || spot.edge === 'bottom') && spot.along > 0.5) ? 'end' : 'start');

/** The pictures the layer draws; a page names one. */
export type DockGlyph = 'snip' | 'record' | 'voice' | 'list';
const DOCK_GLYPHS = { snip: SquareDashedMousePointer, record: Video, voice: Mic, list: ListChecks } as const satisfies Record<DockGlyph, Glyph>;

/** The root of a floating layer: what a page capture leaves out. */
export function GlassLayer({ children }: { readonly children: ReactNode }) {
  return (
    <div className="gl-layer" data-capture-skip="">
      {children}
    </div>
  );
}

/**
 * The pill and the panel it opens into. `label` is the pill's words and its
 * name, `hint` its tooltip; `hidden` takes it out of the way (a capture is
 * being taken); `capsule` stands in its place (a recording's controls).
 * `storageKey` is where its spot is kept on this device.
 *
 * On a page where staff configure something (configures.ts) it rests at the
 * right edge and tucks itself off it, each time such a page comes in front:
 * only a handle stays, with an arrow the way the pill comes out, named
 * `handle.show`, and `handle.hide` while the pill is out. The page keeps the
 * handle's room free (`data-dock-tab`), so the handle covers nothing of it.
 * It never tucks while its panel is open or something records.
 */
export function FloatingDock({
  label,
  hint,
  panelLabel,
  open,
  onOpenChange,
  hidden = false,
  capsule,
  handle,
  storageKey,
  children,
}: {
  readonly label: string;
  readonly hint: string;
  readonly panelLabel: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly hidden?: boolean;
  readonly capsule?: ReactNode;
  readonly handle: { readonly show: string; readonly hide: string };
  readonly storageKey: string;
  readonly children: ReactNode;
}) {
  const pill = useRef<HTMLButtonElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const spot = useRef<Spot>(readSpot(storageKey));
  /** Where it rests on a page it tucks away on: the right edge, at the height it has there. */
  const edgeSpot = useRef<Spot>(spot.current.edge === 'right' ? spot.current : DEFAULT_SPOT);
  const spring = useRef<Spring2D | null>(null);
  const drag = useRef<{ readonly id: number; readonly dx: number; readonly dy: number; readonly from: { x: number; y: number }; moved: boolean; history: { x: number; y: number; at: number }[] } | null>(null);
  /** The pointer's last press moved the dock: the click it ends with opens nothing. */
  const dragged = useRef(false);
  const morph = useRef(springEasing(MORPH));
  const shownRect = useRef<DOMRect | null>(null);
  const [side, setSide] = useState(sideOf(spot.current));
  const visit = useConfiguringVisit();
  const tucks = visit !== null;
  const [tucked, setTucked] = useState(true);
  /** No slide: how it first shows, and what a key did. */
  const [still, setStill] = useState(true);
  const away = tucks && tucked && !open && capsule === undefined;
  const restSpot = () => (tucks ? edgeSpot.current : spot.current);
  const size = () => ({ width: pill.current?.offsetWidth ?? 120, height: pill.current?.offsetHeight ?? 44 });

  // The spring writes the dock's transform directly: no React render per frame.
  useLayoutEffect(() => {
    const element = dock.current;
    if (element === null) return;
    const s = new Spring2D(THROW, (x, y) => {
      element.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    });
    spring.current = s;
    let room = footRoom();
    const place = () => {
      room = footRoom();
      rest.current();
    };
    addEventListener('resize', place);
    // The frame comes and goes with the page, with no resize: a customer page has no bars.
    const frame = new MutationObserver(() => {
      if (footRoom() !== room) place();
    });
    frame.observe(document.body, { childList: true, subtree: true });
    return () => {
      s.stop();
      removeEventListener('resize', place);
      frame.disconnect();
    };
  }, []);

  const rest = useRef<() => void>(() => undefined);
  rest.current = () => {
    const at = pointOf(restSpot(), size(), tucks ? headRoom() : 0);
    dock.current?.style.setProperty('--gl-tuck', `${String(document.documentElement.clientWidth - at.x)}px`);
    spring.current?.set(at.x, at.y);
  };
  useLayoutEffect(() => {
    rest.current();
    if (!tucks) return;
    const root = document.documentElement;
    root.setAttribute('data-dock-tab', '');
    return () => {
      root.removeAttribute('data-dock-tab');
    };
  }, [tucks]);

  const firstVisit = useRef(true);
  useLayoutEffect(() => {
    if (visit === null) return;
    // A drag the last page was left in ends here: the handle is where the page keeps its room.
    if (drag.current !== null) {
      drag.current = null;
      rest.current();
    }
    setTucked(true);
    if (!firstVisit.current) setStill(false);
    firstVisit.current = false;
  }, [visit]);

  // What opened the panel on a tucked dock (its shortcut) leaves the pill out, as a tap on the handle does.
  useEffect(() => {
    if (open) setTucked(false);
  }, [open]);

  const place = useRef<() => void>(() => undefined);
  place.current = () => {
    const element = panel.current;
    const button = pill.current;
    if (element === null || button === null) return;
    const pillRect = button.getBoundingClientRect();
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const left = Math.min(innerWidth - width - GAP, Math.max(GAP, pillRect.left + pillRect.width / 2 > innerWidth / 2 ? pillRect.right - width : pillRect.left));
    const top = Math.min(innerHeight - height - GAP, Math.max(GAP, pillRect.top + pillRect.height / 2 > innerHeight / 2 ? pillRect.bottom - height : pillRect.top));
    const panelRect = new DOMRect(left, top, width, height);
    const inset = (rect: DOMRect, round: number) =>
      `inset(${(rect.top - panelRect.top).toFixed(1)}px ${(panelRect.right - rect.right).toFixed(1)}px ${(panelRect.bottom - rect.bottom).toFixed(1)}px ${(rect.left - panelRect.left).toFixed(1)}px round ${String(round)}px)`;
    const target = open ? panelRect : pillRect;
    const round = open ? 24 : pillRect.height / 2;
    const moved = element.style.left !== `${String(left)}px` || element.style.top !== `${String(top)}px` || element.dataset['size'] !== `${String(width)}x${String(height)}`;
    const settledOpen = element.style.clipPath === 'none';
    if (settledOpen && open && !moved) return;
    if (settledOpen && !moved) {
      // Open and at rest it has no clip (a clip would cut its shadow): put the full clip back, then spring from it.
      element.style.transition = 'none';
      element.style.clipPath = inset(panelRect, 24);
      element.getBoundingClientRect();
    }
    if (moved) {
      const from = shownRect.current ?? pillRect;
      element.style.transition = 'none';
      element.style.left = `${String(left)}px`;
      element.style.top = `${String(top)}px`;
      element.dataset['size'] = `${String(width)}x${String(height)}`;
      element.style.clipPath = inset(from, open && shownRect.current !== null ? 24 : pillRect.height / 2);
      // Read the layout once, so the clip starts from `from` before the transition is set.
      element.getBoundingClientRect();
    }
    element.style.transition = reducedMotion() ? 'opacity 160ms ease' : `clip-path ${String(morph.current.ms)}ms ${morph.current.easing}, opacity 160ms ease`;
    element.style.clipPath = open && reducedMotion() ? 'none' : inset(target, round);
    shownRect.current = target;
  };
  useLayoutEffect(() => {
    place.current();
  });
  useEffect(() => {
    const element = panel.current;
    if (element === null) return;
    const settle = (event: TransitionEvent) => {
      if (event.target === element && event.propertyName === 'clip-path' && element.dataset['open'] !== undefined) element.style.clipPath = 'none';
    };
    element.addEventListener('transitionend', settle);
    return () => {
      element.removeEventListener('transitionend', settle);
    };
  }, []);

  useEffect(() => {
    const element = panel.current;
    if (element === null || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      place.current();
    });
    watch.observe(element);
    return () => {
      watch.disconnect();
    };
  }, []);

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('button')?.focus();
  }, [open]);

  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open && panel.current?.contains(document.activeElement) === true) (away ? grip : pill).current?.focus();
    wasOpen.current = open;
  }, [open, away]);

  const onDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || spring.current === null) return;
    dragged.current = false;
    spring.current.stop();
    const at = spring.current.position();
    drag.current = { id: event.pointerId, dx: event.clientX - at.x, dy: event.clientY - at.y, from: { x: event.clientX, y: event.clientY }, moved: false, history: [{ x: at.x, y: at.y, at: performance.now() }] };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const held = drag.current;
    if (held?.id !== event.pointerId || spring.current === null) return;
    if (!held.moved && Math.hypot(event.clientX - held.from.x, event.clientY - held.from.y) < DRAG_FROM) return;
    held.moved = true;
    dragged.current = true;
    const x = event.clientX - held.dx;
    const y = event.clientY - held.dy;
    spring.current.set(x, y);
    held.history.push({ x, y, at: performance.now() });
    if (held.history.length > 6) held.history.shift();
  };
  const onUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const held = drag.current;
    if (held?.id !== event.pointerId || spring.current === null) return;
    drag.current = null;
    if (!held.moved) return;
    const first = held.history[0];
    const last = held.history.at(-1);
    const seconds = first !== undefined && last !== undefined ? Math.max(0.016, (last.at - first.at) / 1000) : 1;
    const velocity = first !== undefined && last !== undefined ? { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds } : { x: 0, y: 0 };
    const now = spring.current.position();
    if (tucks) {
      const head = headRoom();
      const b = bounds(size(), head);
      const landing = { x: now.x + project(velocity.x), y: now.y + project(velocity.y) };
      edgeSpot.current = { edge: 'right', along: Math.min(1, Math.max(0, (landing.y - b.minY) / Math.max(1, b.maxY - b.minY))) };
      const target = pointOf(edgeSpot.current, size(), head);
      const off = landing.x > b.maxX + size().width / 3;
      if (off) {
        setStill(reducedMotion());
        setTucked(true);
        grip.current?.focus({ preventScroll: true });
      }
      if (reducedMotion()) spring.current.set(target.x, target.y);
      else spring.current.to(target.x, target.y, velocity);
      return;
    }
    const next = spotNear(now.x + project(velocity.x), now.y + project(velocity.y), size());
    spot.current = next;
    setSide(sideOf(next));
    saveSpot(storageKey, next);
    const target = pointOf(next, size());
    if (reducedMotion()) spring.current.set(target.x, target.y);
    else spring.current.to(target.x, target.y, velocity);
  };

  // The browser took the pointer (a scroll, a system gesture): the dock goes back to where it rested.
  const onCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    rest.current();
  };

  return (
    <>
      <div ref={dock} className="gl-dock" data-hidden={hidden || undefined} data-capsule={capsule !== undefined || undefined} data-side={tucks ? 'end' : side} data-away={away || undefined} data-still={still || open || undefined}>
        {capsule}
        <div className="gl-slide">
          {tucks && (
            <button
              ref={grip}
              type="button"
              className="gl-handle"
              aria-label={away ? handle.show : handle.hide}
              aria-expanded={!away}
              onClick={(event) => {
                setStill(event.detail === 0);
                setTucked(!tucked);
              }}
            >
              <span className="gl-glass gl-handle-face">
                <ChevronLeft aria-hidden="true" className="gl-glyph" />
              </span>
            </button>
          )}
          <button
            ref={pill}
            type="button"
            className="gl-glass gl-pill"
            data-open={open || undefined}
            aria-label={label}
            aria-expanded={open}
            title={hint}
            inert={away}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onCancel}
            onClick={(event) => {
              // Every press ends here: a pointer's, a key's, a screen reader's or a voice's (the last three have no detail). Not the click a drag ends with.
              if (event.detail !== 0 && dragged.current) return;
              onOpenChange(!open);
            }}
          >
            <MessageSquareText aria-hidden="true" className="gl-glyph" />
            <span>{label}</span>
          </button>
        </div>
      </div>
      <div ref={panel} className="gl-glass gl-panel" data-open={open || undefined} inert={!open} role="dialog" aria-label={panelLabel}>
        {children}
      </div>
    </>
  );
}

/** The row of actions at the head of a dock's panel, and its close button at the end. */
export function DockBar({ closeLabel, onClose, children }: { readonly closeLabel: string; readonly onClose: () => void; readonly children: ReactNode }) {
  return (
    <div className="gl-panel-bar">
      {children}
      <button type="button" className="gl-icon-button" aria-label={closeLabel} onClick={onClose}>
        <X aria-hidden="true" className="gl-glyph" />
      </button>
    </div>
  );
}

/** One action in a dock's bar: its picture over its words. `pressed` for one that shows something in the panel (a list). */
export function DockAction({ glyph, label, pressed, onClick }: { readonly glyph: DockGlyph; readonly label: string; readonly pressed?: boolean; readonly onClick: () => void }) {
  const Drawn = DOCK_GLYPHS[glyph];
  return (
    <button type="button" className="gl-action" aria-pressed={pressed} onClick={onClick}>
      <Drawn aria-hidden="true" className="gl-glyph" />
      <span>{label}</span>
    </button>
  );
}

/** Solid content under a dock's bar (a list), scrolling inside the panel. */
export function DockSheet({ children }: { readonly children: ReactNode }) {
  return <div className="gl-panel-sheet">{children}</div>;
}

/** One entry of a list in a dock's sheet: its chips and when, its words, the notes under it (replies). */
export function DockEntry({ chips, when, text, notes }: { readonly chips: ReactNode; readonly when: string; readonly text: string; readonly notes: readonly { readonly key: string; readonly label: string; readonly text: string }[] }) {
  return (
    <li className="gl-entry">
      <div className="gl-entry-head">
        {chips}
        <span className="gl-muted gl-small gl-entry-when">{when}</span>
      </div>
      <p className="gl-entry-text">{text}</p>
      {notes.map((note) => (
        <p key={note.key} className="gl-note">
          <span className="gl-label">{note.label}</span> {note.text}
        </p>
      ))}
    </li>
  );
}

/** A list of DockEntry; or, with no entries, the words that say why. */
export function DockEntries({ label, empty, children }: { readonly label: string; readonly empty?: string; readonly children?: ReactNode }) {
  if (empty !== undefined) return <p className="gl-muted gl-sheet-note">{empty}</p>;
  return (
    <ul className="gl-entries" aria-label={label}>
      {children}
    </ul>
  );
}

/** The page, dimmed: drag a region over it, or tap once for all of it. Escape is the caller's (it cancels). */
export function RegionPicker({ hint, cancelLabel, onCancel, onPick }: { readonly hint: string; readonly cancelLabel: string; readonly onCancel: () => void; readonly onPick: (region?: Region) => void }) {
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const [to, setTo] = useState<{ x: number; y: number } | null>(null);
  const rect = from !== null && to !== null ? { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) } : null;
  return (
    <div
      className="gl-snip"
      data-capture-skip=""
      data-selecting={rect !== null || undefined}
      onPointerDown={(event) => {
        if ((event.target as HTMLElement).closest('.gl-snip-hint') !== null) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setFrom({ x: event.clientX, y: event.clientY });
        setTo({ x: event.clientX, y: event.clientY });
      }}
      onPointerMove={(event) => {
        if (from !== null) setTo({ x: event.clientX, y: event.clientY });
      }}
      onPointerUp={() => {
        if (rect === null) return;
        onPick(rect.width < DRAG_FROM * 2 || rect.height < DRAG_FROM * 2 ? undefined : rect);
      }}
    >
      {rect !== null && <div className="gl-snip-rect" style={{ transform: `translate(${String(rect.x)}px, ${String(rect.y)}px)`, width: rect.width, height: rect.height }} />}
      <div className="gl-glass gl-snip-hint" role="status">
        <span>{hint}</span>
        <button type="button" className="gl-button" onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}

/** A count down to a start, centred over the page, read out as it changes. */
export function Countdown({ label, value }: { readonly label: string; readonly value: number }) {
  return (
    <div className="gl-glass gl-countdown" role="status" aria-live="assertive" data-capture-skip="">
      <span className="gl-small">{label}</span>
      <span className="gl-countdown-number" key={value}>
        {value}
      </span>
    </div>
  );
}

const clock = (seconds: number) => `${String(Math.floor(seconds / 60))}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** While something records: a dot in the pill's place, which opens into the time, pause and stop on hover or focus (always open on touch). */
export function RecordingCapsule({
  seconds,
  limit,
  paused,
  labels,
  onPause,
  onResume,
  onStop,
}: {
  readonly seconds: number;
  readonly limit: number;
  readonly paused: boolean;
  readonly labels: { readonly recording: string; readonly paused: string; readonly pause: string; readonly resume: string; readonly stop: string };
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onStop: () => void;
}) {
  return (
    <div className="gl-glass gl-recording" role="group" aria-label={paused ? labels.paused : labels.recording} data-paused={paused || undefined}>
      <span className="gl-rec-dot" aria-hidden="true" />
      <span className="gl-rec-time">
        {clock(seconds)} <span className="gl-muted">/ {clock(limit)}</span>
      </span>
      <button type="button" className="gl-icon-button" aria-label={paused ? labels.resume : labels.pause} onClick={paused ? onResume : onPause}>
        {paused ? <Play aria-hidden="true" className="gl-glyph" /> : <Pause aria-hidden="true" className="gl-glyph" />}
      </button>
      <button type="button" className="gl-icon-button gl-stop" aria-label={labels.stop} onClick={onStop}>
        <Square aria-hidden="true" className="gl-glyph" />
      </button>
    </div>
  );
}

/** A short line over the page that goes by itself (the caller times it). */
export function GlassNotice({ children }: { readonly children: ReactNode }) {
  return (
    <p className="gl-glass gl-notice" role="status" data-capture-skip="">
      {children}
    </p>
  );
}
