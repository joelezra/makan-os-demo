export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const SKIP = '[data-capture-skip]';
const MAX_SCALE = 2;

/**
 * The DOM is drawn from the top of the document, where a fixed bar sits at
 * the document's edge and a sticky header at its place in the flow, not where
 * the person sees them. So for the moment of the capture, every fixed and
 * stuck element is pinned where it shows (a translate to its on-screen spot),
 * then put back.
 */
function pinFloating(): () => void {
  const undo: (() => void)[] = [];
  for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
    if (element.closest(SKIP) !== null) continue;
    const { position } = getComputedStyle(element);
    if (position !== 'fixed' && position !== 'sticky') continue;
    const shown = element.getBoundingClientRect();
    const before = { position: element.style.position, translate: element.style.translate, top: element.style.top, left: element.style.left, width: element.style.width };
    if (position === 'fixed') {
      element.style.width = `${String(shown.width)}px`;
      element.style.position = 'absolute';
    } else {
      element.style.position = 'relative';
      element.style.top = '0px';
    }
    const moved = element.getBoundingClientRect();
    element.style.translate = `${String(shown.left - moved.left)}px ${String(shown.top - moved.top)}px`;
    undo.push(() => {
      Object.assign(element.style, before);
    });
  }
  return () => {
    for (const step of undo.reverse()) step();
  };
}

/** The window as a canvas at the screen's pixel density (at most 2x), cropped to `region` when given (window coordinates). Elements under `data-capture-skip` are left out. */
export async function capturePage(region?: Region): Promise<HTMLCanvasElement> {
  const { domToCanvas } = await import('modern-screenshot');
  const scale = Math.min(MAX_SCALE, Math.max(1, devicePixelRatio));
  const { scrollX, scrollY, innerWidth, innerHeight } = window;
  const unpin = pinFloating();
  let page: HTMLCanvasElement;
  try {
    page = await domToCanvas(document.body, {
      scale,
      width: Math.max(document.body.scrollWidth, innerWidth + scrollX),
      height: scrollY + innerHeight,
      backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
      filter: (node) => !(node instanceof Element && node.matches(SKIP)),
    });
  } finally {
    unpin();
  }
  const crop = region ?? { x: 0, y: 0, width: innerWidth, height: innerHeight };
  const out = document.createElement('canvas');
  out.width = Math.round(crop.width * scale);
  out.height = Math.round(crop.height * scale);
  const context = out.getContext('2d');
  if (context === null) throw new Error('no 2d canvas');
  context.drawImage(page, (scrollX + crop.x) * scale, (scrollY + crop.y) * scale, crop.width * scale, crop.height * scale, 0, 0, out.width, out.height);
  return out;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) reject(new Error('the picture could not be encoded'));
      else resolve(blob);
    }, 'image/png');
  });
}
