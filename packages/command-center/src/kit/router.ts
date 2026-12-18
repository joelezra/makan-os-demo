import { createContext, useContext, useSyncExternalStore } from 'react';
import { useMountEffect } from './hooks.ts';

const listeners = new Set<() => void>();

let scrollOwed = false;

const asks: { readonly question: string }[] = [];

let address: string | undefined;

const here = () => location.pathname + location.search + location.hash;

export function mayLeave(): boolean {
  const ask = asks.at(-1);
  return ask === undefined || window.confirm(ask.question);
}

/** Until the returned release is called, a move off this page (navigate, the back button) asks the question first and stays on a no. */
export function askBeforeLeaving(question: string): () => void {
  const ask = { question };
  asks.push(ask);
  return () => {
    const at = asks.indexOf(ask);
    if (at >= 0) asks.splice(at, 1);
  };
}

export function navigate(to: string, options: { readonly replace?: boolean } = {}): void {
  if (!mayLeave()) return;
  if (options.replace === true) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  address = here();
  scrollOwed = true;
  for (const listener of listeners) listener();
}

function moved(): void {
  if (address !== undefined && here() !== address && !mayLeave()) {
    history.pushState(null, '', address);
    return;
  }
  address = here();
  for (const listener of listeners) listener();
}

export function takeScroll(): void {
  if (!scrollOwed) return;
  scrollOwed = false;
  window.scrollTo(0, 0);
}

/** To sign-in, coming back here after: a cashier station signed out at the end of a shift opens on the counter again. */
export function toSignIn(): void {
  if (location.pathname === '/sign-in') return;
  navigate(`/sign-in?${new URLSearchParams({ next: location.pathname + location.search }).toString()}`, { replace: true });
}

/** Drawn, it goes to sign-in (toSignIn): what a page shows for a read that answered `signed out` (useShown). */
export function ToSignIn(): null {
  useMountEffect(toSignIn);
  return null;
}

/** Where sign-in goes on: the page that sent the browser there, a path of this app only. */
export function afterSignIn(): string | null {
  const next = new URLSearchParams(location.search).get('next');
  return next !== null && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export interface Place {
  readonly path: string;
  readonly query: URLSearchParams;
}

let place: { readonly at: string; readonly place: Place } | undefined;

/** The place as of the last read, the same object until the address changes, so React sees no change where there is none. */
export function currentPlace(): Place {
  const at = location.pathname + location.search;
  if (place?.at !== at) place = { at, place: { path: location.pathname, query: new URLSearchParams(location.search) } };
  return place.place;
}

export function subscribe(update: () => void): () => void {
  if (listeners.size === 0) {
    address = here();
    window.addEventListener('popstate', moved);
  }
  listeners.add(update);
  return () => {
    listeners.delete(update);
    if (listeners.size === 0) window.removeEventListener('popstate', moved);
  };
}

export interface Shown {
  readonly place: Place;
  readonly moving: boolean;
}

export const PlaceContext = createContext<Shown | null>(null);

const still = () => () => undefined;

/**
 * The page's place: the one PlaceProvider shows, so a page held on screen
 * through a move keeps reading its own. Outside one, read through
 * useSyncExternalStore, which reads it again once it has subscribed: a
 * child that navigates in its first effect (a redirect) runs before its
 * parent subscribes, and is not missed.
 */
export function usePlace(): Place {
  const shown = useContext(PlaceContext);
  const live = useSyncExternalStore(shown === null ? subscribe : still, currentPlace);
  return shown?.place ?? live;
}

export function useAddress(): Place {
  return useSyncExternalStore(subscribe, currentPlace);
}

/** Whether a move to another place is on its way: the page moved from is still on screen. */
export function useMoving(): boolean {
  return useContext(PlaceContext)?.moving ?? false;
}
