import { useEffect, useState } from 'react';
import type { Status } from '../src/contract.ts';
import { strings } from './strings.ts';

export const BASE = '/__showroom/';

const listeners = new Set<() => void>();

export function go(to: string): void {
  history.pushState(null, '', to);
  window.scrollTo(0, 0);
  for (const listener of listeners) listener();
}

export function setQuery(name: string, value: string | undefined): void {
  const url = new URL(location.href);
  if (value === undefined || value === '') url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  history.replaceState(null, '', url);
  for (const listener of listeners) listener();
}

export function usePlace(): { readonly journey?: string; readonly query: URLSearchParams } {
  const read = () => {
    const journey = location.pathname.startsWith(`${BASE}j/`) ? decodeURIComponent(location.pathname.slice(`${BASE}j/`.length)) : undefined;
    return { ...(journey !== undefined && { journey }), query: new URLSearchParams(location.search) };
  };
  const [place, setPlace] = useState(read);
  useEffect(() => {
    const update = () => {
      setPlace(read());
    };
    listeners.add(update);
    window.addEventListener('popstate', update);
    return () => {
      listeners.delete(update);
      window.removeEventListener('popstate', update);
    };
  }, []);
  return place;
}

export const journeyHref = (id: string) => `${BASE}j/${encodeURIComponent(id)}`;

const ago = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function relative(iso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000);
  if (minutes === 0) return strings.justNow;
  if (Math.abs(minutes) < 60) return ago.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return Math.abs(hours) < 48 ? ago.format(hours, 'hour') : ago.format(Math.round(hours / 24), 'day');
}

export const statusLabel: Readonly<Record<Status, string>> = { proven: strings.proven, 'not proven': strings.notProven, 'not checked': strings.notChecked };
export const statusClass: Readonly<Record<Status, string>> = { proven: 'is-proven', 'not proven': 'is-not-proven', 'not checked': 'is-not-checked' };
