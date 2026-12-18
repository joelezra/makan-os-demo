/** `value` as the bytes of a JSON file: two-space indented, ending in a newline. */
export const jsonFileBytes = (value: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);

/** The bytes as a body `put` takes. */
export async function* bodyOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield await Promise.resolve(bytes);
}
