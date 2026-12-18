/** `name` as lowercase letters, digits and dashes, at most `max` long: a link name or a station id made from what a person typed. */
function slugOf(name: string, max: number): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

/** A slug of `name` that none of `taken` is, numbered from 2 when it must be; `fallback` when `name` has no letter or digit. */
export function freeSlug(name: string, taken: ReadonlySet<string>, options: { readonly max: number; readonly fallback: string }): string {
  const base = slugOf(name, options.max) || options.fallback;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, options.max - String(n).length - 1)}-${String(n)}`;
    if (!taken.has(next)) return next;
  }
}
