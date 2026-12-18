// probe: R14
import { a } from './cycle-a.ts';

export const b = (n: number): number => (n > 0 ? a(n - 1) : 0);
