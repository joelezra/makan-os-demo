// probe: E14
export const ENVS = ['local', 'test', 'staging', 'production'] as const;
export type Env = 'production' | 'staging' | 'test' | 'local';
