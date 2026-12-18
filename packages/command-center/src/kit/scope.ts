import { createContext, useContext, useEffect } from 'react';

/** What a screen is (screen.tsx): office and guest screens are CALM, counter and wall screens RUSH, a wall on the dark ground. */
export type ScreenKind = 'office' | 'counter' | 'wall' | 'guest';

/** The screen a control is drawn on; null on a page not moved to the kit yet (E07's legacy mark), which keeps the old look until it moves. */
export const ScreenContext = createContext<ScreenKind | null>(null);
export const useScreen = (): ScreenKind | null => useContext(ScreenContext);

export const Level = createContext<2 | 3 | 4>(2);

export const useLevel = (): 2 | 3 | 4 => useContext(Level);

/** True inside a boxed Section (a card, an inset, the box being edited): a list or a note in it draws no box of its own, as there is never a box inside a box. */
export const InBox = createContext(false);

export const useInBox = (): boolean => useContext(InBox);


export const FRAME = {
  office: { density: 'calm', ground: 'light', width: 'max-w-[40rem]' },
  guest: { density: 'calm', ground: 'light', width: 'max-w-[30rem]' },
  counter: { density: 'rush', ground: 'light', width: 'max-w-none' },
  wall: { density: 'rush', ground: 'dark', width: 'max-w-none' },
} as const satisfies Record<ScreenKind, { readonly density: 'calm' | 'rush'; readonly ground: 'light' | 'dark'; readonly width: string }>;

export type Look = 'member';

/** Sets the density, the ground and the look on <html> while a screen is shown (Radix overlays render outside the page and read the same tokens). Off (`on` false) for a page inside the staff frame, whose frame sets them while it stays. */
export function useFrame(kind: ScreenKind, look?: Look, on = true): void {
  const frame = FRAME[kind];
  useEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    html.dataset['density'] = frame.density;
    html.dataset['ground'] = frame.ground;
    if (look !== undefined) html.dataset['look'] = look;
    return () => {
      delete html.dataset['density'];
      delete html.dataset['ground'];
      delete html.dataset['look'];
    };
  }, [frame, look, on]);
}
