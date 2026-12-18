import { ChevronDown } from '../glyphs.tsx';
import { cn } from './cn.ts';

/**
 * The down chevron that ends every trigger which opens a list (a select, a
 * menu button): 16 px in the second ink, whichever kit box holds it. Its size
 * wins over a button's 20 px icons. On another ground, the trigger sets the
 * colour (`[&_svg]:text-on-brand`).
 */
export function UiChevron({ className }: { readonly className?: string }) {
  return <ChevronDown aria-hidden="true" className={cn('size-s4! shrink-0 text-ink-2', className)} />;
}
