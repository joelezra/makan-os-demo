// probe: R06
// ky resolves (probes/repo/node_modules/ky, a fake package): the rule matches the resolved path, not only an unresolved bare name.
import ky from 'ky';

export const client = ky;
