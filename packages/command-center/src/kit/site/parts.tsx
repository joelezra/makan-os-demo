import { useEffect, useId, type ReactNode } from 'react';

/** A picture a part shows: its address and its words for a screen reader (empty when it only decorates). */
export interface SitePicture {
  readonly src: string;
  readonly alt: string;
}

function Glyph({ kind }: { readonly kind: 'next' | 'back' | 'more' | 'less' | 'tick' | 'chilli' }) {
  const paths: Readonly<Record<typeof kind, ReactNode>> = {
    next: <path d="M5 12h14M13 6l6 6-6 6" />,
    back: <path d="M19 12H5M11 6l-6 6 6 6" />,
    more: <path d="M12 5v14M5 12h14" />,
    less: <path d="M5 12h14" />,
    tick: <path d="M5 12.5 10 17 19 7" />,
    chilli: (
      <>
        <path d="M7 9c0 7 5 12 13 12-1-4-3-11-8-14" fill="currentColor" stroke="none" />
        <path d="M12 7c-1-2-3-3-5-2M12 7c0-2 1-4 3-4" />
      </>
    ),
  };
  return (
    <svg className="site-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[kind]}
    </svg>
  );
}

function Lines({ text }: { readonly text: string }) {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, index) => (
        <span key={index} className="site-line">
          {line}
        </span>
      ))}
    </>
  );
}

function Picture({ picture, className }: { readonly picture: SitePicture | null; readonly className: string }) {
  return picture === null ? <span className={`${className} site-picture-none`} aria-hidden="true" /> : <img className={className} src={picture.src} alt={picture.alt} loading="lazy" decoding="async" />;
}

/**
 * A whole screen of the ordering site, cream or the brand's red: what sits at
 * its top (a hero or a top bar), its body, which scrolls, and what stays at
 * its foot (an action, a total bar). The title is the browser tab's.
 */
export function SiteFrame({ title, tone = 'cream', top, children, foot }: { readonly title: string; readonly tone?: 'cream' | 'red'; readonly top?: ReactNode; readonly children?: ReactNode; readonly foot?: ReactNode }) {
  useEffect(() => {
    document.title = title.replaceAll('\n', ' ');
  }, [title]);
  return (
    <div className="site-frame" data-tone={tone}>
      {top}
      <main className="site-frame-body">{children}</main>
      {foot === undefined ? null : <div className="site-frame-foot">{foot}</div>}
    </div>
  );
}

/** The opening band: the logo, a kicker in capitals, the display title (a line per `\n`), the lead, and a picture at its side. */
export function SiteHero({ kicker, title, lead, logo, art }: { readonly kicker: string; readonly title: string; readonly lead: string; readonly logo: SitePicture | null; readonly art?: SitePicture | null }) {
  return (
    <header className="site-hero">
      {logo === null ? null : <img className="site-hero-logo" src={logo.src} alt={logo.alt} />}
      <span className="site-kicker">{kicker}</span>
      <h1 className="site-display site-hero-title">
        <Lines text={title} />
      </h1>
      <p className="site-hero-lead">{lead}</p>
      {art == null ? null : <img className="site-hero-art" src={art.src} alt={art.alt} />}
      <span className="site-hero-edge" aria-hidden="true" />
    </header>
  );
}

/** The bar over a step: a round back button, the step line, an optional title under it and the logo at its end. */
export function SiteTopBar({ step, title, backLabel, onBack, logo = null }: { readonly step: string; readonly title?: string; readonly backLabel: string; readonly onBack?: (() => void) | undefined; readonly logo?: SitePicture | null }) {
  return (
    <header className="site-top">
      {onBack === undefined ? null : (
        <button type="button" className="site-round" aria-label={backLabel} onClick={onBack}>
          <Glyph kind="back" />
        </button>
      )}
      <span className="site-top-words">
        <span className="site-top-step">{step}</span>
        {title === undefined ? null : <span className="site-display site-top-title">{title}</span>}
      </span>
      {logo === null ? null : <img className="site-top-logo" src={logo.src} alt={logo.alt} />}
    </header>
  );
}

/** A heading in the display face: `page` large and red (a step's title), `part` smaller in ink, with words at its end; a line under it. */
export function SiteHeading({ title, level = 'part', aside, lead }: { readonly title: string; readonly level?: 'page' | 'part'; readonly aside?: string; readonly lead?: string }) {
  const Tag = level === 'page' ? 'h1' : 'h2';
  return (
    <div className="site-heading" data-level={level}>
      <span className="site-heading-row">
        <Tag className="site-display site-heading-title">
          <Lines text={title} />
        </Tag>
        {aside === undefined ? null : <span className="site-heading-aside">{aside}</span>}
      </span>
      {lead === undefined ? null : <p className="site-heading-lead">{lead}</p>}
    </div>
  );
}

/** One choice of a row of pills: on, off, or `full`, shown and not to be picked; `marks` draws that many chillies before its words. */
export interface SiteChoice {
  readonly id: string;
  readonly label: string;
  readonly state: 'on' | 'off' | 'full';
  readonly marks?: number;
}

/**
 * Pills to pick one of: a grid of `columns` (or a row that fills, with
 * `columns` left out). `red` marks the picked one in the brand's red, `ink`
 * in ink. Each is a radio to a screen reader, named by `label`.
 */
export function SiteChoices({ label, choices, onPick, columns, tone = 'red' }: { readonly label: string; readonly choices: readonly SiteChoice[]; readonly onPick: (id: string) => void; readonly columns?: 2 | 3; readonly tone?: 'red' | 'ink' }) {
  return (
    <div className="site-choices" role="radiogroup" aria-label={label} data-columns={columns ?? 'fill'} data-tone={tone}>
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          role="radio"
          aria-checked={choice.state === 'on'}
          disabled={choice.state === 'full'}
          className="site-pill site-tap"
          data-state={choice.state}
          onClick={() => {
            onPick(choice.id);
          }}
        >
          {choice.marks === undefined || choice.marks === 0 ? null : (
            <span className="site-marks">
              {Array.from({ length: choice.marks }, (_, index) => (
                <Glyph key={index} kind="chilli" />
              ))}
            </span>
          )}
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** A row of tabs that scrolls sideways on a phone: the current one in ink. */
export function SiteTabs({ label, tabs, current, onPick }: { readonly label: string; readonly tabs: readonly { readonly id: string; readonly label: string }[]; readonly current: string; readonly onPick: (id: string) => void }) {
  return (
    <div className="site-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === current}
          className="site-pill site-tap"
          data-state={tab.id === current ? 'on' : 'off'}
          onClick={() => {
            onPick(tab.id);
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** A card to pick one of a list by: its picture, title and note, a ring and a tick when picked; sold out, it is greyed with `soldOutLabel` and a tap still reaches `onPick`. */
export function PickCard({ title, note, picture, picked, soldOutLabel, onPick }: { readonly title: string; readonly note?: string; readonly picture: SitePicture | null; readonly picked: boolean; readonly soldOutLabel?: string | null; readonly onPick: () => void }) {
  const soldOut = soldOutLabel != null;
  return (
    <button type="button" className="site-card site-pick site-tap" aria-pressed={picked} data-picked={picked} data-sold-out={soldOut} onClick={onPick}>
      <Picture picture={picture} className="site-pick-picture" />
      <span className="site-pick-words">
        <span className="site-display site-pick-title">{title}</span>
        {note === undefined ? null : <span className="site-pick-note">{note}</span>}
        {soldOut ? <span className="site-flag">{soldOutLabel}</span> : null}
      </span>
      <span className="site-pick-mark" aria-hidden="true">
        {picked ? <Glyph kind="tick" /> : null}
      </span>
    </button>
  );
}

/** Tiles two to a row. */
export function SiteGrid({ children }: { readonly children: ReactNode }) {
  return <div className="site-grid">{children}</div>;
}

/** The words a tile's buttons are read by: to add the first, one more, one less. */
export interface TileLabels {
  readonly add: string;
  readonly more: string;
  readonly less: string;
}

/**
 * One thing to count in: its picture, name and a line under it, and a +/-
 * stepper once one is in (`count` with its words, `countText`). Before
 * that, one button with `addText`. `row` sets the picture beside the name,
 * `photo` across the top. Sold out, the tile says `soldOutLabel`, takes no
 * more and a tap reaches `onSoldOut`; one already in can still come out.
 */
export function MenuItemTile({
  name,
  detail,
  picture,
  look = 'row',
  count,
  countText,
  addText,
  labels,
  soldOutLabel,
  onMore,
  onLess,
  onSoldOut,
}: {
  readonly name: string;
  readonly detail?: string;
  readonly picture: SitePicture | null;
  readonly look?: 'row' | 'photo';
  readonly count: number;
  readonly countText: string;
  readonly addText: string;
  readonly labels: TileLabels;
  readonly soldOutLabel?: string | null;
  readonly onMore: () => void;
  readonly onLess: () => void;
  readonly onSoldOut?: () => void;
}) {
  const soldOut = soldOutLabel != null;
  return (
    <div className="site-card site-tile" data-look={look} data-sold-out={soldOut}>
      <span className="site-tile-head">
        <Picture picture={picture} className="site-tile-picture" />
        <span className="site-tile-words">
          <span className="site-tile-name">{name}</span>
          {detail === undefined ? null : <span className="site-tile-detail">{detail}</span>}
        </span>
      </span>
      {count > 0 ? (
        <span className="site-stepper">
          <button type="button" className="site-step site-tap" data-dir="less" aria-label={labels.less} onClick={onLess}>
            <Glyph kind="less" />
          </button>
          <span className="site-stepper-count" aria-live="polite">
            {countText}
          </span>
          <button type="button" className="site-step site-tap" data-dir="more" aria-label={labels.more} disabled={soldOut} onClick={onMore}>
            <Glyph kind="more" />
          </button>
        </span>
      ) : soldOut ? (
        <button type="button" className="site-add site-tap" data-sold-out="true" onClick={onSoldOut}>
          {soldOutLabel}
        </button>
      ) : (
        <button type="button" className="site-add site-tap" aria-label={labels.add} onClick={onMore}>
          <Glyph kind="more" />
          {addText}
        </button>
      )}
    </div>
  );
}

/** A level toward a mark: the fill (amber under the mark, green from it), the mark itself and a line of words under it. */
export function WeightMeter({ label, value, mark, most, hint }: { readonly label: string; readonly value: number; readonly mark: number; readonly most: number; readonly hint: string }) {
  const id = useId();
  const share = (part: number) => `${String(Math.round(Math.min(1, Math.max(0, part / most)) * 1000) / 10)}%`;
  return (
    <div className="site-meter">
      <span className="site-meter-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={most} aria-valuenow={Math.min(value, most)} aria-describedby={id}>
        <span className="site-meter-fill" data-reached={value >= mark} style={{ width: share(value) }} />
        <span className="site-meter-mark" style={{ left: share(mark) }} />
      </span>
      <span className="site-meter-hint" id={id}>
        {hint}
      </span>
    </div>
  );
}

/** One large figure with its unit, and a labelled amount at the other end of the row. */
export function SiteFigures({ value, unit, label, amount }: { readonly value: string; readonly unit: string; readonly label: string; readonly amount: string }) {
  return (
    <div className="site-figures">
      <span className="site-figures-main">
        <span className="site-display site-figures-value">{value}</span>
        <span className="site-display site-figures-unit">{unit}</span>
      </span>
      <span className="site-figures-side">
        <span className="site-figures-label">{label}</span>
        <span className="site-display site-figures-amount">{amount}</span>
      </span>
    </div>
  );
}

/** What the big action does: go on (`onClick`), not yet (`blocked`, the words saying why), or wait for an answer (`waiting`, the words saying for what). */
export type SiteActionState = { readonly label: string; readonly onClick: () => void } | { readonly blocked: string } | { readonly waiting: string };

/** The step's one big action: a red pill with an arrow, a dashed line while it cannot go, a pulsing line while it waits. `small` sits in a total bar. */
export function SiteAction({ action, size = 'big', tone = 'red', arrow = true }: { readonly action: SiteActionState; readonly size?: 'big' | 'small'; readonly tone?: 'red' | 'light' | 'quiet'; readonly arrow?: boolean }) {
  if ('blocked' in action)
    return (
      <span className="site-action" data-size={size} data-state="blocked">
        {action.blocked}
      </span>
    );
  if ('waiting' in action)
    return (
      <span className="site-action" data-size={size} data-state="waiting" role="status">
        {action.waiting}
      </span>
    );
  return (
    <button type="button" className="site-action site-tap" data-size={size} data-tone={tone} onClick={action.onClick}>
      <span className={tone === 'red' ? 'site-display site-action-label' : 'site-action-label'}>{action.label}</span>
      {arrow && tone === 'red' ? <Glyph kind="next" /> : null}
    </button>
  );
}

/** The sheet at a screen's foot: a labelled total and the action beside it. */
export function TotalBar({ label, amount, action }: { readonly label: string; readonly amount: string; readonly action: SiteActionState }) {
  return (
    <div className="site-total">
      <span className="site-total-words">
        <span className="site-label">{label}</span>
        <span className="site-display site-total-amount">{amount}</span>
      </span>
      <SiteAction action={action} size="small" />
    </div>
  );
}

/** One line of a summary: a small picture, its name, and a detail or an amount at its end. */
export interface SummaryLine {
  readonly key: string;
  readonly name: string;
  readonly picture?: SitePicture | null;
  readonly detail?: string;
  readonly amount?: string;
}

/** A card that sums something up: an optional head (picture, title, detail, amount) over a rule, then its lines. */
export function SummaryCard({ head, lines, round = false }: { readonly head?: { readonly title: string; readonly detail: string; readonly amount: string; readonly picture: SitePicture | null }; readonly lines: readonly SummaryLine[]; readonly round?: boolean }) {
  return (
    <section className="site-card site-summary" data-round={round}>
      {head === undefined ? null : (
        <span className="site-summary-head">
          <Picture picture={head.picture} className="site-summary-picture" />
          <span className="site-summary-words">
            <span className="site-display site-summary-title">{head.title}</span>
            <span className="site-summary-detail">{head.detail}</span>
          </span>
          <span className="site-display site-summary-amount">{head.amount}</span>
        </span>
      )}
      {head === undefined || lines.length === 0 ? null : <span className="site-rule" aria-hidden="true" />}
      {lines.length === 0 ? null : (
        <ul className="site-summary-lines">
          {lines.map((line) => (
            <li key={line.key} className="site-summary-line">
              {line.picture === undefined ? null : <Picture picture={line.picture} className="site-summary-line-picture" />}
              <span className="site-summary-line-name">{line.name}</span>
              {line.detail === undefined ? null : <span className="site-summary-line-detail">{line.detail}</span>}
              {line.amount === undefined ? null : <span className="site-summary-line-amount">{line.amount}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A card of a picture and a line or two: a word on how the order travels, where to collect it. */
export function InfoCard({ picture = null, title, text }: { readonly picture?: SitePicture | null; readonly title?: string; readonly text: string }) {
  return (
    <div className="site-card site-info">
      {picture === null ? null : <img className="site-info-picture" src={picture.src} alt={picture.alt} />}
      <span className="site-info-words">
        {title === undefined ? null : <span className="site-info-title">{title}</span>}
        <span className="site-info-text">{text}</span>
      </span>
    </div>
  );
}

/** A labelled text box, at least 16 px so a phone does not zoom into it. */
export function SiteTextField({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  autoComplete,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly autoComplete?: string;
}) {
  const id = useId();
  return (
    <span className="site-field">
      <label className="site-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="site-input"
        type="text"
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete={autoComplete}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </span>
  );
}

/** A line the page says about the step: a problem to act on, or a word to note. */
export function SiteNotice({ tone = 'problem', text }: { readonly tone?: 'problem' | 'note'; readonly text: string }) {
  return (
    <p className="site-notice" data-tone={tone} role={tone === 'problem' ? 'alert' : 'status'}>
      {text}
    </p>
  );
}

/** The last screen's panel, on the red frame: the logo, the display title, a big code on a cream card under its label, and the lead. */
export function DonePanel({ logo, title, codeLabel, code, lead, art = null }: { readonly logo: SitePicture | null; readonly title: string; readonly codeLabel: string; readonly code: string; readonly lead: string; readonly art?: SitePicture | null }) {
  return (
    <div className="site-done">
      {logo === null ? null : <img className="site-done-logo" src={logo.src} alt={logo.alt} />}
      <h1 className="site-display site-done-title">
        <Lines text={title} />
      </h1>
      <span className="site-done-code">
        <span className="site-label">{codeLabel}</span>
        <span className="site-display site-done-code-value">{code}</span>
      </span>
      <p className="site-done-lead">{lead}</p>
      {art === null ? null : <img className="site-done-art" src={art.src} alt={art.alt} />}
    </div>
  );
}
