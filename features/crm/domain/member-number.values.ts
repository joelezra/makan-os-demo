/**
 * A member number in what staff typed: six or seven digits, not starting
 * with 0. A phone number in any form is never one: Malaysian numbers start
 * with 0 or the country code and are longer, Singapore's have eight digits.
 */
export function memberNumberOf(typed: string): number | null {
  const trimmed = typed.trim();
  return /^[1-9]\d{5,6}$/.test(trimmed) ? Number(trimmed) : null;
}
