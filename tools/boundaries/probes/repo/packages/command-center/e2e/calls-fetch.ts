// probe: R06
export const health = (): Promise<Response> => globalThis.fetch('http://localhost:4173/api/health');
