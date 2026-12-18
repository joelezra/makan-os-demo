import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ClaimedBinding } from '@makan/contracts';
import { marketOf } from '@makan/contracts/client';
import { marketFormat, type MarketFormat } from '../market.ts';
import { Unanswered, claimStation, type AtStation } from '../api.ts';
import { loginHashOf, newPairingSecret, pairingCodeOf } from './pairing.ts';

/** What a claim answers a stock station: its group, its name, the one stock location it records at, and the login it calls as. */
export type StockStationBinding = Extract<ClaimedBinding, { readonly kind: 'stock' }>;

type Held = { readonly step: 'pairing'; readonly secret: string; readonly login: string } | { readonly step: 'bound'; readonly login: string; readonly binding: StockStationBinding };

const STORED_AS = 'makan.stock-station';
const ASK_EVERY_MS = 3000;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

const freshPairing = (): Held => ({ step: 'pairing', secret: newPairingSecret(), login: newPairingSecret() });

function isStockBinding(value: unknown): value is StockStationBinding {
  if (typeof value !== 'object' || value === null) return false;
  const binding = value as Readonly<Record<string, unknown>>;
  return binding.kind === 'stock' && typeof binding.groupId === 'string' && typeof binding.stationId === 'string' && typeof binding.stationName === 'string' && typeof binding.stockLocationId === 'string' && typeof binding.stockLocationName === 'string';
}

function readHeld(): Held {
  try {
    const held = JSON.parse(localStorage.getItem(STORED_AS) ?? 'null') as Readonly<Record<string, unknown>> | null;
    if (held?.step === 'pairing' && typeof held.secret === 'string' && SECRET.test(held.secret) && typeof held.login === 'string' && SECRET.test(held.login)) return { step: 'pairing', secret: held.secret, login: held.login };
    if (held?.step === 'bound' && typeof held.login === 'string' && SECRET.test(held.login) && isStockBinding(held.binding)) return { step: 'bound', login: held.login, binding: held.binding };
  } catch {
    return keep(freshPairing());
  }
  return keep(freshPairing());
}

const listeners = new Set<() => void>();
let current: Held | undefined;

function keep(held: Held): Held {
  current = held;
  localStorage.setItem(STORED_AS, JSON.stringify(held));
  for (const heard of listeners) heard();
  return held;
}

function held(): Held {
  current ??= readHeld();
  return current;
}

function subscribe(heard: () => void): () => void {
  listeners.add(heard);
  return () => listeners.delete(heard);
}

/** This phone as a bound stock station: its binding, who its calls come from (`as`, the kit's AtStation), and its group's market for money, counts and dates. */
export interface BoundStockStation {
  readonly binding: StockStationBinding;
  readonly as: AtStation;
  readonly format: MarketFormat;
}

/** Why the phone still shows its pairing QR: no scan yet, a QR that was no longer valid (a new one is shown), a station bound as another kind, too many tries, or no answer. */
export type PairingNote = 'waiting' | 'new code' | 'not a stock station' | 'too many tries' | 'no connection';

export type StockStationState = { readonly state: 'pairing'; readonly code: string | null; readonly note: PairingNote } | { readonly state: 'bound'; readonly station: BoundStockStation };

/** Forgets the binding and starts pairing again, with a new secret and a new login: what a phone does once it was unbound, or to be bound elsewhere. */
export function pairAgain(): void {
  keep(freshPairing());
}

/**
 * The phone's binding, held across reloads. Unbound, it shows its pairing
 * QR and asks the cloud every few seconds whether a scan bound it
 * (`/api/station/claim`), while the page is open; bound as a stock station,
 * it keeps the binding and stops asking.
 */
export function useStockStation(): StockStationState {
  const now = useSyncExternalStore(subscribe, held);
  const [code, setCode] = useState<{ readonly secret: string; readonly text: string } | null>(null);
  const [note, setNote] = useState<PairingNote>('waiting');
  const pairing = now.step === 'pairing' ? now : null;

  useEffect(() => {
    if (pairing === null) return undefined;
    let stopped = false;
    void pairingCodeOf(pairing.secret).then((text) => {
      if (!stopped) setCode({ secret: pairing.secret, text });
    });
    return () => {
      stopped = true;
    };
  }, [pairing]);

  useEffect(() => {
    if (pairing === null) return undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (): Promise<void> => {
      const answer = await claimStation({ secret: pairing.secret, loginHash: await loginHashOf(pairing.login) });
      if (stopped) return;
      let waitMs = ASK_EVERY_MS;
      if (answer instanceof Unanswered) setNote('no connection');
      else if (answer.claim === 'waiting') setNote((was) => (was === 'no connection' || was === 'too many tries' ? 'waiting' : was));
      else if (answer.claim === 'too many tries') {
        setNote('too many tries');
        waitMs = answer.retryAfterSeconds * 1000;
      } else if (answer.claim === 'pairing QR not valid') {
        setNote('new code');
        keep(freshPairing());
        return;
      } else if (isStockBinding(answer.binding)) {
        keep({ step: 'bound', login: pairing.login, binding: answer.binding });
        return;
      } else {
        setNote('not a stock station');
        keep(freshPairing());
        return;
      }
      timer = setTimeout(() => void ask(), waitMs);
    };
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pairing]);

  const bound = useMemo(() => (now.step === 'bound' ? { binding: now.binding, as: { station: now.login }, format: marketFormat(marketOf(now.binding.market)) } : null), [now]);
  if (bound !== null) return { state: 'bound', station: bound };
  return { state: 'pairing', code: pairing !== null && code?.secret === pairing.secret ? code.text : null, note };
}
