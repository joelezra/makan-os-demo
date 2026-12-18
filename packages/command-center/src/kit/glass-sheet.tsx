import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Circle, Highlighter, MoveUpRight, PenLine, Redo2, Square, Type, Undo2, X, type Glyph } from './glyphs.tsx';
import { canvasToPng } from './capture.ts';
import { MORPH, springEasing } from './motion.ts';
import { Level, ScreenContext } from './scope.ts';
import './glass.css';

/**
 * A glass sheet over the page (a native modal dialog: the page behind is
 * inert, focus stays inside, Escape asks to close), and what goes in it: a
 * picture to mark up, a recording to play back. Kit controls inside draw as
 * on an office screen.
 */
export function GlassSheet({ title, closeLabel, busy = false, onClose, media, children }: { readonly title: string; readonly closeLabel: string; readonly busy?: boolean; readonly onClose: () => void; readonly media?: ReactNode; readonly children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const entry = useMemo(() => springEasing(MORPH), []);
  useEffect(() => {
    const element = dialog.current;
    if (element !== null && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="gl-layer gl-dialog"
      data-capture-skip=""
      style={{ '--gl-sheet-ease': entry.easing, '--gl-sheet-ms': `${String(entry.ms)}ms` } as CSSProperties}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <ScreenContext.Provider value="office">
        <Level.Provider value={3}>
          <div className="gl-sheet">
            <header className="gl-glass gl-sheet-bar">
              <h2 id={titleId} className="gl-sheet-title">
                {title}
              </h2>
              <button type="button" className="gl-icon-button" aria-label={closeLabel} onClick={onClose} disabled={busy}>
                <X aria-hidden="true" className="gl-glyph" />
              </button>
            </header>
            <div className="gl-sheet-body" data-media={media !== undefined || undefined}>
              {media}
              <div className="gl-sheet-side">{children}</div>
            </div>
          </div>
        </Level.Provider>
      </ScreenContext.Provider>
    </dialog>
  );
}

/** A recording, a voice note or a picture, played back or shown on a solid ground. */
export function MediaPreview({ kind, src, label }: { readonly kind: 'video' | 'audio' | 'image'; readonly src: string; readonly label: string }) {
  return (
    <figure className="gl-media" data-kind={kind}>
      {kind === 'video' && <video className="gl-video" src={src} controls playsInline preload="metadata" aria-label={label} />}
      {kind === 'audio' && (
        <>
          <figcaption className="gl-label">{label}</figcaption>
          <audio src={src} controls preload="metadata" />
        </>
      )}
      {kind === 'image' && (
        <a href={src} target="_blank" rel="noreferrer" className="gl-image-link">
          <img className="gl-image" src={src} alt={label} />
        </a>
      )}
    </figure>
  );
}

/**
 * Markup on a captured picture: pen, highlighter, box, circle, arrow and
 * text, in six colours, with undo and redo (also Cmd or Ctrl+Z, with Shift to
 * redo). Marks are kept as shapes, not pixels, so undo is exact; the picture
 * sent is the capture with the marks drawn on it at full resolution. The
 * tools and the colours are radio groups: arrow keys move along them.
 */
export type Tool = 'pen' | 'highlighter' | 'box' | 'ellipse' | 'arrow' | 'text';
type Point = { readonly x: number; readonly y: number };
type Shape =
  | { readonly tool: 'pen' | 'highlighter'; readonly colour: string; readonly width: number; readonly points: readonly Point[] }
  | { readonly tool: 'box' | 'ellipse' | 'arrow'; readonly colour: string; readonly width: number; readonly from: Point; readonly to: Point }
  | { readonly tool: 'text'; readonly colour: string; readonly size: number; readonly at: Point; readonly text: string };

const TOOLS: readonly { readonly tool: Tool; readonly glyph: Glyph }[] = [
  { tool: 'pen', glyph: PenLine },
  { tool: 'highlighter', glyph: Highlighter },
  { tool: 'box', glyph: Square },
  { tool: 'ellipse', glyph: Circle },
  { tool: 'arrow', glyph: MoveUpRight },
  { tool: 'text', glyph: Type },
];
const COLOURS = [
  { name: 'red', value: '#d7000f' },
  { name: 'amber', value: '#f5a300' },
  { name: 'green', value: '#1f8a3b' },
  { name: 'blue', value: '#2563eb' },
  { name: 'ink', value: '#11141c' },
  { name: 'white', value: '#ffffff' },
] as const;

function draw(context: CanvasRenderingContext2D, shape: Shape): void {
  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = shape.colour;
  context.fillStyle = shape.colour;
  switch (shape.tool) {
    case 'pen':
    case 'highlighter': {
      if (shape.tool === 'highlighter') {
        context.globalAlpha = 0.38;
        context.globalCompositeOperation = 'multiply';
      }
      context.lineWidth = shape.width;
      context.beginPath();
      shape.points.forEach((point, i) => {
        if (i === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      if (shape.points.length === 1 && shape.points[0] !== undefined) context.lineTo(shape.points[0].x + 0.1, shape.points[0].y);
      context.stroke();
      break;
    }
    case 'box': {
      context.lineWidth = shape.width;
      const x = Math.min(shape.from.x, shape.to.x);
      const y = Math.min(shape.from.y, shape.to.y);
      context.beginPath();
      context.roundRect(x, y, Math.abs(shape.to.x - shape.from.x), Math.abs(shape.to.y - shape.from.y), shape.width * 1.5);
      context.stroke();
      break;
    }
    case 'ellipse': {
      context.lineWidth = shape.width;
      context.beginPath();
      context.ellipse((shape.from.x + shape.to.x) / 2, (shape.from.y + shape.to.y) / 2, Math.abs(shape.to.x - shape.from.x) / 2, Math.abs(shape.to.y - shape.from.y) / 2, 0, 0, Math.PI * 2);
      context.stroke();
      break;
    }
    case 'arrow': {
      context.lineWidth = shape.width;
      const angle = Math.atan2(shape.to.y - shape.from.y, shape.to.x - shape.from.x);
      const head = shape.width * 4.5;
      context.beginPath();
      context.moveTo(shape.from.x, shape.from.y);
      context.lineTo(shape.to.x - Math.cos(angle) * head * 0.6, shape.to.y - Math.sin(angle) * head * 0.6);
      context.stroke();
      context.beginPath();
      context.moveTo(shape.to.x, shape.to.y);
      context.lineTo(shape.to.x - head * Math.cos(angle - 0.45), shape.to.y - head * Math.sin(angle - 0.45));
      context.lineTo(shape.to.x - head * Math.cos(angle + 0.45), shape.to.y - head * Math.sin(angle + 0.45));
      context.closePath();
      context.fill();
      break;
    }
    case 'text': {
      context.font = `700 ${String(shape.size)}px 'Inter Variable', 'Noto Sans SC Variable', system-ui, sans-serif`;
      context.textBaseline = 'top';
      context.lineWidth = shape.size / 5;
      context.strokeStyle = shape.colour === '#ffffff' ? '#11141c' : '#ffffff';
      context.strokeText(shape.text, shape.at.x, shape.at.y);
      context.fillText(shape.text, shape.at.x, shape.at.y);
      break;
    }
  }
  context.restore();
}

export interface Markup {
  /** The picture with its marks, as a PNG. */
  readonly png: () => Promise<Blob>;
}

export type Colour = (typeof COLOURS)[number]['name'];

export interface MarkupLabels {
  readonly tools: string;
  readonly colours: string;
  readonly undo: string;
  readonly redo: string;
  readonly typeHere: string;
  readonly canvas: string;
  readonly tool: Readonly<Record<Tool, string>>;
  readonly colour: Readonly<Record<Colour, string>>;
}

export function MarkupCanvas({ base, labels, bind }: { readonly base: HTMLCanvasElement; readonly labels: MarkupLabels; readonly bind: (markup: Markup) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<Tool>('pen');
  const [colour, setColour] = useState<string>(COLOURS[0].value);
  const [shapes, setShapes] = useState<readonly Shape[]>([]);
  const [undone, setUndone] = useState<readonly Shape[]>([]);
  const [drawing, setDrawing] = useState<Shape | null>(null);
  const [typing, setTyping] = useState<{ readonly at: Point; readonly css: Point; readonly size: number; readonly text: string } | null>(null);

  const render = useCallback(
    (extra: Shape | null) => {
      const context = canvas.current?.getContext('2d');
      if (context === undefined || context === null) return;
      context.clearRect(0, 0, base.width, base.height);
      context.drawImage(base, 0, 0);
      for (const shape of shapes) draw(context, shape);
      if (extra !== null) draw(context, extra);
    },
    [base, shapes],
  );

  useEffect(() => {
    render(drawing);
  }, [render, drawing]);

  useEffect(() => {
    bind({
      png: () => {
        const out = document.createElement('canvas');
        out.width = base.width;
        out.height = base.height;
        const context = out.getContext('2d');
        if (context === null) return Promise.reject(new Error('no 2d canvas'));
        context.drawImage(base, 0, 0);
        for (const shape of shapes) draw(context, shape);
        return canvasToPng(out);
      },
    });
  }, [base, shapes, bind]);

  const scaleOf = () => {
    const rect = canvas.current?.getBoundingClientRect();
    return rect === undefined || rect.width === 0 ? 1 : base.width / rect.width;
  };
  const pointOf = (event: PointerEvent): Point => {
    const rect = canvas.current?.getBoundingClientRect();
    if (rect === undefined) return { x: 0, y: 0 };
    const k = base.width / rect.width;
    return { x: (event.clientX - rect.left) * k, y: (event.clientY - rect.top) * k };
  };

  const commit = (shape: Shape) => {
    setShapes((before) => [...before, shape]);
    setUndone([]);
  };
  const undo = () => {
    const last = shapes.at(-1);
    if (last === undefined) return;
    setShapes(shapes.slice(0, -1));
    setUndone([...undone, last]);
  };
  const redo = () => {
    const last = undone.at(-1);
    if (last === undefined) return;
    setUndone(undone.slice(0, -1));
    setShapes([...shapes, last]);
  };

  const commitText = () => {
    if (typing !== null && typing.text.trim() !== '') commit({ tool: 'text', colour, size: typing.size, at: typing.at, text: typing.text.trim() });
    setTyping(null);
  };

  const onDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary) return;
    const point = pointOf(event);
    const k = scaleOf();
    if (tool === 'text') {
      // No mousedown after this, so the press does not take focus from the words about to be typed.
      event.preventDefault();
      commitText();
      const rect = canvas.current?.getBoundingClientRect();
      if (rect === undefined) return;
      setTyping({ at: point, css: { x: event.clientX - rect.left, y: event.clientY - rect.top }, size: Math.round(20 * k), text: '' });
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const width = (tool === 'highlighter' ? 18 : 4) * k;
    setDrawing(tool === 'pen' || tool === 'highlighter' ? { tool, colour, width, points: [point] } : { tool, colour, width, from: point, to: point });
  };
  const onMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (drawing === null || !event.isPrimary) return;
    const point = pointOf(event);
    switch (drawing.tool) {
      case 'pen':
      case 'highlighter':
        setDrawing({ ...drawing, points: [...drawing.points, point] });
        break;
      case 'box':
      case 'ellipse':
      case 'arrow':
        setDrawing({ ...drawing, to: point });
        break;
      case 'text':
        break;
    }
  };
  const onUp = () => {
    if (drawing === null) return;
    const tiny = (drawing.tool === 'box' || drawing.tool === 'ellipse' || drawing.tool === 'arrow') && Math.hypot(drawing.to.x - drawing.from.x, drawing.to.y - drawing.from.y) < 4;
    if (!tiny) commit(drawing);
    setDrawing(null);
  };

  const roving = <V,>(values: readonly V[], current: V, choose: (value: V) => void) => (event: KeyboardEvent) => {
    const at = values.indexOf(current);
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = values[(at + step + values.length) % values.length];
    if (next === undefined) return;
    choose(next);
    const group = event.currentTarget as HTMLElement;
    requestAnimationFrame(() => {
      group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    });
  };

  return (
    <div
      className="gl-annotate"
      onKeyDown={(event) => {
        const typingInField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
        if (typingInField || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return;
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }}
    >
      <div className="gl-glass gl-tools" role="toolbar" aria-label={labels.tools}>
        <div role="radiogroup" aria-label={labels.tools} className="gl-tool-group gl-tool-kinds" onKeyDown={roving(TOOLS.map((entry) => entry.tool), tool, setTool)}>
          {TOOLS.map((entry) => (
            <button
              key={entry.tool}
              type="button"
              role="radio"
              aria-checked={tool === entry.tool}
              tabIndex={tool === entry.tool ? 0 : -1}
              className="gl-tool"
              title={labels.tool[entry.tool]}
              aria-label={labels.tool[entry.tool]}
              onClick={() => {
                setTool(entry.tool);
              }}
            >
              <entry.glyph aria-hidden="true" className="gl-glyph" />
            </button>
          ))}
        </div>
        <span className="gl-tool-rule" data-at="tools" aria-hidden="true" />
        <div role="radiogroup" aria-label={labels.colours} className="gl-tool-group gl-tool-colours" onKeyDown={roving(COLOURS.map((entry) => entry.value), colour, setColour)}>
          {COLOURS.map((entry) => (
            <button
              key={entry.name}
              type="button"
              role="radio"
              aria-checked={colour === entry.value}
              tabIndex={colour === entry.value ? 0 : -1}
              className="gl-swatch"
              aria-label={labels.colour[entry.name]}
              title={labels.colour[entry.name]}
              onClick={() => {
                setColour(entry.value);
              }}
            >
              <span style={{ background: entry.value }} />
            </button>
          ))}
        </div>
        <span className="gl-tool-rule" data-at="colours" aria-hidden="true" />
        <div className="gl-tool-group gl-history">
          <button type="button" className="gl-tool" aria-label={labels.undo} title={labels.undo} disabled={shapes.length === 0} onClick={undo}>
            <Undo2 aria-hidden="true" className="gl-glyph" />
          </button>
          <button type="button" className="gl-tool" aria-label={labels.redo} title={labels.redo} disabled={undone.length === 0} onClick={redo}>
            <Redo2 aria-hidden="true" className="gl-glyph" />
          </button>
        </div>
      </div>
      <div className="gl-stage" ref={stage}>
        <canvas
          ref={canvas}
          width={base.width}
          height={base.height}
          className="gl-canvas"
          data-tool={tool}
          role="img"
          aria-label={labels.canvas}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        />
        {typing !== null && (
          <input
            className="gl-text-entry"
            style={{ left: typing.css.x, top: typing.css.y, color: colour }}
            aria-label={labels.typeHere}
            placeholder={labels.typeHere}
            autoFocus
            value={typing.text}
            onChange={(event) => {
              setTyping({ ...typing, text: event.target.value });
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitText();
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                setTyping(null);
              }
            }}
            onBlur={commitText}
          />
        )}
      </div>
    </div>
  );
}
