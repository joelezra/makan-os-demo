import { Barcode, Bell, Coins, Download, Fire, Globe, Languages, ListFilter, LockOpen, Plus, QrCode, RefreshCw, Soup, Stack, Tray, type Glyph } from './glyphs.tsx';

/** The pictures a button can carry; the kit draws them, so a page names one and imports no icon. */
export type ActionIcon = 'refresh' | 'qr' | 'plus' | 'filter' | 'download' | 'unlock';

const GLYPHS = { refresh: RefreshCw, qr: QrCode, plus: Plus, filter: ListFilter, download: Download, unlock: LockOpen } as const satisfies Record<ActionIcon, Glyph>;

export function ActionGlyph({ icon }: { readonly icon: ActionIcon }) {
  const Drawn = GLYPHS[icon];
  return <Drawn aria-hidden="true" />;
}

/** The pictures a Section's heading can carry, so a page of several sections reads at a glance: what each box is for. */
export type SectionIcon = 'spice' | 'soup' | 'price' | 'extras' | 'site' | 'trays' | 'items' | 'names' | 'attention';

const SECTION_GLYPHS = { spice: Fire, soup: Soup, price: Coins, extras: Stack, site: Globe, trays: Tray, items: Barcode, names: Languages, attention: Bell } as const satisfies Record<SectionIcon, Glyph>;

/** A section's picture in Phosphor's duotone weight: the shape in the tile's colour over a lighter fill of it. */
export function SectionGlyph({ icon }: { readonly icon: SectionIcon }) {
  const Drawn = SECTION_GLYPHS[icon];
  return <Drawn aria-hidden="true" weight="duotone" />;
}
