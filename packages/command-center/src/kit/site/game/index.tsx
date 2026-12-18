import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { htmlLang } from '../../locale.ts';
import './game.css';


/** Grams as a person reads them, in the page's language: "1,234 g". */
export function grams(value: number): string {
  return `${new Intl.NumberFormat(htmlLang()).format(value)} g`;
}

/** A share of one as a whole percent in the page's language: "97%". */
export function percent(share: number): string {
  return new Intl.NumberFormat(htmlLang(), { style: 'percent', maximumFractionDigits: 0 }).format(share);
}

/** The whole game page: the brand's cream ground, one narrow column, the band at the top. */
export function GameScreen({ title, band, children }: { readonly title: string; readonly band: ReactNode; readonly children?: ReactNode }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <div className="kg">
      <main className="kg-screen">
        <div className="kg-band">{band}</div>
        {children}
      </main>
    </div>
  );
}

/** The screen's heading, with an optional small line above it. */
export function GameTitle({ kicker, children }: { readonly kicker?: string; readonly children: ReactNode }) {
  return (
    <h1 className="kg-title">
      {kicker === undefined ? null : <span className="kg-kicker">{kicker}</span>}
      {children}
    </h1>
  );
}

/** A section's heading inside a screen. */
export function GameHeading({ children }: { readonly children: ReactNode }) {
  return <h2 className="kg-section-title">{children}</h2>;
}

/** A paragraph: plain, muted (a side note) or big (the one line that matters). */
export function GameText({ tone = 'plain', children }: { readonly tone?: 'plain' | 'muted' | 'big'; readonly children: ReactNode }) {
  return (
    <p className="kg-text" data-tone={tone}>
      {children}
    </p>
  );
}

/** Blocks one under another. */
export function GameStack({ gap = 'normal', children }: { readonly gap?: 'normal' | 'tight'; readonly children: ReactNode }) {
  return (
    <div className="kg-stack" data-gap={gap}>
      {children}
    </div>
  );
}

/** Blocks side by side, sharing the width. */
export function GameRow({ children }: { readonly children: ReactNode }) {
  return <div className="kg-row">{children}</div>;
}

/** The game's button: primary (the brand red), secondary (outlined) or quiet (a text link look). */
export function GameButton({ look = 'primary', onClick, disabled = false, label, children }: { readonly look?: 'primary' | 'secondary' | 'quiet'; readonly onClick: () => void; readonly disabled?: boolean; readonly label?: string; readonly children: ReactNode }) {
  return (
    <button type="button" className="kg-button" data-look={look} onClick={onClick} disabled={disabled} aria-label={label}>
      {children}
    </button>
  );
}

/** A link with the game button's look: to the join page or the member page, in a new tab when `newTab`, so the game stays where it was. */
export function GameLink({ look = 'primary', href, newTab = false, children }: { readonly look?: 'primary' | 'secondary' | 'quiet'; readonly href: string; readonly newTab?: boolean; readonly children: ReactNode }) {
  return (
    <a className="kg-button" data-look={look} href={href} {...(newTab && { target: '_blank', rel: 'noopener' })}>
      {children}
    </a>
  );
}

/** A line set apart: information, a warning, or a win. Announced to a screen reader when it appears. */
export function GameNotice({ tone = 'info', children }: { readonly tone?: 'info' | 'warn' | 'win'; readonly children: ReactNode }) {
  return (
    <p className="kg-notice" data-tone={tone} role={tone === 'warn' ? 'alert' : 'status'}>
      {children}
    </p>
  );
}

/** How to play, numbered. */
export function GameSteps({ steps }: { readonly steps: readonly string[] }) {
  return (
    <ol className="kg-steps">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  );
}

/** A dark band for one line that names who sent the player here and what to beat. */
export function GameBanner({ children }: { readonly children: ReactNode }) {
  return <div className="kg-banner">{children}</div>;
}

/** A grid of ingredient tiles. */
export function IngredientGrid({ children }: { readonly children: ReactNode }) {
  return <div className="kg-grid">{children}</div>;
}

/** One ingredient: a tap picks it once more with the tongs; the small minus takes one pick back. */
export function IngredientTile({ name, picks, hue, pickLabel, undoLabel, onPick, onUndo }: { readonly name: string; readonly picks: number; readonly hue: number; readonly pickLabel: string; readonly undoLabel: string; readonly onPick: () => void; readonly onUndo: () => void }) {
  return (
    <div className="kg-tile-wrap" data-hue={String(hue % 8)}>
      <button type="button" className="kg-tile" data-picked={picks > 0 ? 'yes' : 'no'} onClick={onPick} aria-label={pickLabel}>
        <span className="kg-swatch" aria-hidden="true" />
        <span>{name}</span>
      </button>
      {picks > 0 ? (
        <>
          <span className="kg-badge" aria-hidden="true">
            {picks}
          </span>
          <button type="button" className="kg-undo" onClick={onUndo} aria-label={undoLabel}>
            −
          </button>
        </>
      ) : null}
    </div>
  );
}

function spot(index: number): { readonly x: number; readonly y: number } {
  const angle = index * 2.399963;
  const ring = Math.sqrt(index + 1) / Math.sqrt(61);
  return { x: 100 + Math.cos(angle) * ring * 70, y: 78 - Math.abs(Math.sin(angle)) * ring * 26 - Math.min(index, 60) * 0.35 };
}

/** The bowl as picked so far: one piece per pick, in its ingredient's colour, the newest dropping in. */
export function BowlView({ picks, caption }: { readonly picks: readonly { readonly key: string; readonly hue: number; readonly picks: number }[]; readonly caption: string }) {
  const pieces = useMemo(() => picks.flatMap((line) => Array.from({ length: line.picks }, (_, n) => ({ id: `${line.key}-${String(n)}`, hue: line.hue % 8 }))), [picks]);
  const seen = useRef(new Set<string>());
  const fresh = pieces.filter((piece) => !seen.current.has(piece.id)).map((piece) => piece.id);
  useEffect(() => {
    seen.current = new Set(pieces.map((piece) => piece.id));
  }, [pieces]);
  return (
    <figure className="kg-stack" data-gap="tight">
      <svg className="kg-bowl" viewBox="0 0 200 150" role="img" aria-label={caption}>
        <ellipse className="kg-bowl-rim" cx="100" cy="70" rx="92" ry="22" />
        <ellipse className="kg-bowl-soup" cx="100" cy="70" rx="84" ry="17" />
        {pieces.slice(0, 120).map((piece, index) => {
          const at = spot(index);
          return <circle key={piece.id} className="kg-chunk" data-hue={String(piece.hue)} data-new={fresh.includes(piece.id) ? 'yes' : 'no'} cx={at.x} cy={at.y} r="7" />;
        })}
        <path className="kg-bowl-body" d="M8 72 Q 20 140 100 142 Q 180 140 192 72 Q 160 96 100 96 Q 40 96 8 72 Z" />
        <path className="kg-bowl-band" d="M30 112 Q 100 128 170 112 L 166 120 Q 100 136 34 120 Z" />
      </svg>
      <figcaption className="kg-bowl-count">{caption}</figcaption>
    </figure>
  );
}

/** The guess: a big number of grams, typed or stepped down and up. */
export function GuessInput({ label, value, onValue, min, max, steps }: { readonly label: string; readonly value: number | null; readonly onValue: (next: number | null) => void; readonly min: number; readonly max: number; readonly steps: { readonly less: string; readonly more: string; readonly by: number } }) {
  const id = 'kg-guess';
  const step = (by: number) => {
    onValue(Math.min(max, Math.max(min, (value ?? 0) + by)));
  };
  return (
    <div className="kg-stack" data-gap="tight">
      <label className="kg-guess-label" htmlFor={id}>
        {label}
      </label>
      <div className="kg-guess">
        <button
          type="button"
          className="kg-step"
          aria-label={steps.less}
          onClick={() => {
            step(-steps.by);
          }}
        >
          −{steps.by}
        </button>
        <span className="kg-input-wrap">
          <input
            id={id}
            className="kg-input"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={value === null ? '' : String(value)}
            onChange={(event) => {
              const digits = event.target.value.replace(/\D/g, '').slice(0, 5);
              onValue(digits === '' ? null : Math.min(max, Number(digits)));
            }}
          />
          <span className="kg-unit" aria-hidden="true">
            g
          </span>
        </span>
        <button
          type="button"
          className="kg-step"
          aria-label={steps.more}
          onClick={() => {
            step(steps.by);
          }}
        >
          +{steps.by}
        </button>
      </div>
    </div>
  );
}

function useCountUp(to: number): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(to);
      return;
    }
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const done = Math.min(1, (now - started) / 900);
      setShown(Math.round(to * (1 - (1 - done) ** 3)));
      if (done < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [to]);
  return shown;
}

/** The reveal: the guess beside the bowl's real weight (counting up), how far off, and a bar of how close. */
export function RevealPanel({ labels, guessGrams, bowlGrams, offByGrams, closeness }: { readonly labels: { readonly guess: string; readonly bowl: string; readonly offBy: string; readonly closeness: string }; readonly guessGrams: number; readonly bowlGrams: number; readonly offByGrams: number; readonly closeness: number }) {
  const counted = useCountUp(bowlGrams);
  const [fill, setFill] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setFill(Math.max(0, Math.min(1, closeness)));
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [closeness]);
  return (
    <div className="kg-stack">
      <div className="kg-reveal">
        <div className="kg-figure">
          <span className="kg-figure-label">{labels.guess}</span>
          <span className="kg-figure-value">{grams(guessGrams)}</span>
        </div>
        <div className="kg-figure">
          <span className="kg-figure-label">{labels.bowl}</span>
          <span className="kg-figure-value" aria-live="polite">
            {grams(counted)}
          </span>
        </div>
        <div className="kg-figure" data-wide="yes">
          <span className="kg-figure-label">{labels.offBy}</span>
          <span className="kg-figure-value">{grams(offByGrams)}</span>
        </div>
      </div>
      <div className="kg-stack" data-gap="tight">
        <span className="kg-guess-label">
          {labels.closeness} {percent(closeness)}
        </span>
        <div className="kg-meter" role="presentation">
          <div className="kg-meter-fill" style={{ width: `${String(fill * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}

/** The reward tiers, closest first; the one a guess reached marked. */
export function TierLadder({ tiers, label }: { readonly label: string; readonly tiers: readonly { readonly key: string; readonly name: string; readonly note: string; readonly reached: boolean }[] }) {
  return (
    <ul className="kg-ladder" aria-label={label}>
      {tiers.map((tier) => (
        <li key={tier.key} data-reached={tier.reached ? 'yes' : 'no'}>
          <span>{tier.name}</span>
          <span className="kg-ladder-note">{tier.note}</span>
        </li>
      ))}
    </ul>
  );
}

/** The result card on the tray paper's check: made to screenshot and share. */
export function ResultCard({ kicker, big, line, sub }: { readonly kicker: string; readonly big: string; readonly line: string; readonly sub: string }) {
  return (
    <section className="kg-card" aria-label={kicker}>
      <div className="kg-card-inner">
        <span className="kg-card-kicker">{kicker}</span>
        <span className="kg-card-big">{big}</span>
        <span className="kg-card-line">{line}</span>
        <span className="kg-card-sub">{sub}</span>
      </div>
    </section>
  );
}

/** The leaderboard: rank, name and how close, the player's own rows marked. */
export function LeaderboardList({ label, rows }: { readonly label: string; readonly rows: readonly { readonly key: string; readonly rank: number; readonly name: string; readonly note: string; readonly you: boolean }[] }) {
  return (
    <ol className="kg-board" aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} data-you={row.you ? 'yes' : 'no'}>
          <span className="kg-rank">{row.rank}</span>
          <span>{row.name}</span>
          <span className="kg-board-note">{row.note}</span>
        </li>
      ))}
    </ol>
  );
}
