/** Runs at most `max` of the works handed to it at once; the rest wait their turn, first come first served. */
export interface Limiter {
  <T>(work: () => Promise<T>): Promise<T>;
  /** How many works wait for a place now, so a caller can turn one away rather than queue it. */
  readonly waiting: number;
}

export function limiter(max: number): Limiter {
  let active = 0;
  const waiting: (() => void)[] = [];
  const limit = async <T>(work: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else active += 1;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next === undefined) active -= 1;
      else next();
    }
  };
  return Object.defineProperty(limit, 'waiting', { get: () => waiting.length }) as Limiter;
}
