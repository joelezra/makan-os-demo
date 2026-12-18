// probe: R06
export const ping = (): Promise<Response> => globalThis.fetch('https://example.com');
