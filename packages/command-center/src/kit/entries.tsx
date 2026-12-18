import type { ReactNode } from 'react';

/** Words someone wrote, kept as they wrote them: their line breaks stay. */
export function Prose({ children }: { readonly children: string }) {
  return <p className="text-body leading-[1.5] whitespace-pre-wrap text-ink">{children}</p>;
}

/** One line of a table cell that may run long: cut with an ellipsis, whole on hover. */
export function OneLine({ children }: { readonly children: string }) {
  return (
    <span className="block max-w-[32rem] min-w-0 truncate font-semibold text-ink" title={children}>
      {children}
    </span>
  );
}

/**
 * Short lines in order (a log: steps, errors, replies), each with a quiet
 * lead before it (a time). `mono` for machine words (paths, ids); `boxed`
 * for lines that are messages.
 */
export function Lines({ items, ordered = false, mono = false, boxed = false }: { readonly items: readonly { readonly key: string; readonly lead?: string; readonly text: ReactNode }[]; readonly ordered?: boolean; readonly mono?: boolean; readonly boxed?: boolean }) {
  const List = ordered ? 'ol' : 'ul';
  return (
    <List className={`flex flex-col ${boxed ? 'gap-s2' : 'gap-s1'} ${mono ? 'text-caption [font-family:ui-monospace,SFMono-Regular,Menlo,monospace]' : 'text-body'} [overflow-wrap:anywhere] text-ink`}>
      {items.map((item) => (
        <li key={item.key} className={boxed ? 'rounded-control bg-sunk px-s3 py-s2' : ''}>
          {item.lead !== undefined && <span className="text-muted tabular-nums">{item.lead} </span>}
          {item.text}
        </li>
      ))}
    </List>
  );
}

/**
 * Rows of a file as the file reads: each row stays one line, and a row wider
 * than the page scrolls inside this box, not the page. `label` says what the
 * rows are to someone who cannot see them; the box takes focus so the keys scroll it.
 */
export function FileLines({ lines, label, testId }: { readonly lines: readonly string[]; readonly label: string; readonly testId?: string }) {
  return (
    <pre tabIndex={0} aria-label={label} className="max-w-full overflow-x-auto rounded-control bg-sunk px-s3 py-s2 text-caption [font-family:ui-monospace,SFMono-Regular,Menlo,monospace] whitespace-pre text-ink focus-visible:outline-2 focus-visible:outline-brand" data-testid={testId}>
      {lines.join('\n')}
    </pre>
  );
}

/** A sentence in which the words named by `keep` (a card number, with its hyphens) are never broken across two lines. */
export function Unbroken({ children, keep }: { readonly children: string; readonly keep: readonly string[] }) {
  const words = [...new Set(keep)].filter((word) => word !== '').sort((a, b) => b.length - a.length);
  if (words.length === 0) return children;
  const parts = children.split(new RegExp(`(${words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`));
  return parts.map((part, at) =>
    at % 2 === 1 ? (
      <span key={at} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** Machine words in a sentence (an id, a path). */
export function Mono({ children }: { readonly children: string }) {
  return <code className="text-caption [font-family:ui-monospace,SFMono-Regular,Menlo,monospace] [overflow-wrap:anywhere]">{children}</code>;
}

/** A link opening in a new tab: out of the app (a GitHub issue), or a page read beside a form, which keeps what was typed (the full privacy notice). */
export function ExternalLink({ href, children }: { readonly href: string; readonly children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-semibold text-brand underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand">
      {children}
    </a>
  );
}
