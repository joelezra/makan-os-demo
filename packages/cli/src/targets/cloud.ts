import { cliName, type Registry } from '@makan/contracts';
import type { StaffAccountAnswer, StaffPasswordAnswer, WireOutcome } from '@makan/cloud';
import { SafetyRefusal, Unreachable, UsageError } from '../errors.ts';
import type { CallAs, Target, TargetSelection } from '../target.ts';

/**
 * HTTP to a running cloud (staging, or a local `makan-cloud`). `run` posts to
 * `/api/g/:group/:feature/:command`, `show` gets `/api/g/:group/:feature/show/:projection`,
 * `outcomes` gets `/api/g/:group/outcomes`.
 * A staff actor sends the session in `POS_SESSION` as a bearer token (the
 * staff dev token until staff sign-in, unit 3); a customer sends none; a
 * system actor cannot be claimed over HTTP. Unreachable or no answer within
 * 10 s -> exit 3. `drill` and `observe` use the cloud's emulator routes and
 * are refused (exit 4) where it runs real adapters. The only network code in
 * the CLI; uses global `fetch`.
 */
const TIMEOUT_MS = 10_000;

export function cloudTarget(selection: TargetSelection, registry: Registry): Promise<Target> {
  const { address } = selection;
  if (address === undefined) return Promise.reject(new UsageError('--cloud needs the cloud address'));
  const base = address.replace(/\/+$/, '');

  const call = async (path: string, init: RequestInit = {}): Promise<Response> => {
    try {
      return await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new Unreachable(`${base} did not answer: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const resultOf = async (response: Response): Promise<WireOutcome> => {
    const body = (await response.json().catch(() => undefined)) as { result?: WireOutcome } | undefined;
    if (body?.result === undefined) throw new Unreachable(`${base} answered ${String(response.status)} without an envelope`);
    return body.result;
  };
  const headersFor = (as: CallAs): Record<string, string> => {
    const station = as.station === undefined ? {} : { station: as.station };
    if (as.pass !== undefined) return { authorization: `Pass ${as.pass}`, ...station };
    if (as.supplierPass !== undefined) return { authorization: `SupplierPass ${as.supplierPass}`, ...station };
    if (as.actor.kind === 'system' || as.actor.kind === 'device' || as.actor.kind === 'supervised') throw new UsageError(`a ${as.actor.kind} actor cannot be claimed over HTTP; use --as staff or --as customer`);
    return { ...(as.actor.kind === 'staff' && selection.session !== undefined && { authorization: `Bearer ${selection.session}` }), ...station };
  };

  const searchOf = (query: unknown): string => {
    const params = new URLSearchParams();
    if (typeof query === 'object' && query !== null) {
      for (const [field, value] of Object.entries(query)) if (value !== undefined) params.set(field, typeof value === 'string' ? value : JSON.stringify(value));
    }
    return params.size > 0 ? `?${params.toString()}` : '';
  };

  return Promise.resolve({
    info: { kind: 'cloud', address: base, readOnly: selection.readOnly },
    async run(feature, command, input, as) {
      const headers = { 'content-type': 'application/json', ...headersFor(as), ...(as.commandId !== undefined && { 'command-id': as.commandId }) };
      return resultOf(await call(`/api/g/${selection.groupId}/${feature}/${command}`, { method: 'POST', headers, body: JSON.stringify(input ?? {}) }));
    },
    show: async (feature, projection, query, as) => resultOf(await call(`/api/g/${selection.groupId}/${feature}/show/${projection}${searchOf(query)}`, { headers: headersFor(as) })),
    outcomes: async (query, as) => resultOf(await call(`/api/g/${selection.groupId}/outcomes${searchOf(query)}`, { headers: headersFor(as) })),
    rejections: async (as) => resultOf(await call(`/api/g/${selection.groupId}/rejections`, { headers: headersFor(as) })),
    async drill(feature, process, scenario) {
      const found = registry.process(feature, process);
      if (found === undefined) throw new UsageError(`${feature} has no process '${process}'`);
      if (found.seam === null) throw new UsageError(`${feature}'s process '${process}' calls no seam, so there is nothing to drill`);
      const seam = found.seam.name;
      const response = await call(`/__emulator/${cliName(seam)}/arm`, { method: 'POST', body: JSON.stringify({ scenario }) });
      if (response.status === 404) throw new SafetyRefusal(`${base} runs real adapters: drills need a cloud on emulator adapters`);
      if (!response.ok) throw new UsageError(((await response.json()) as { refused?: string }).refused ?? `drill refused (${String(response.status)})`);
    },
    async observe(seam, key) {
      const response = await call(`/__emulator/${cliName(seam)}/${encodeURIComponent(key)}`);
      if (response.status === 404) return undefined;
      return (await response.json()) as object;
    },
    async addStaffAccount(email, password, role, { outletIds, stockLocationIds }) {
      if (selection.session === undefined) throw new UsageError('pos staff add --cloud needs POS_SESSION, an owner session of the group (the staff dev token)');
      const response = await call(`/api/g/${selection.groupId}/staff-accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${selection.session}` },
        body: JSON.stringify({ email, password, role, outletIds, stockLocationIds }),
      });
      const answer = (await response.json().catch(() => undefined)) as StaffAccountAnswer | undefined;
      if (answer?.outcome === undefined) throw new Unreachable(`${base} answered ${String(response.status)} without a staff account answer`);
      return answer;
    },
    async setStaffPassword(email, password) {
      if (selection.session === undefined) throw new UsageError('pos staff set-password --cloud needs POS_SESSION, an owner session of the group (the staff dev token)');
      const response = await call(`/api/g/${selection.groupId}/staff-accounts/password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${selection.session}` },
        body: JSON.stringify({ email, password }),
      });
      const answer = (await response.json().catch(() => undefined)) as StaffPasswordAnswer | undefined;
      if (answer?.outcome === undefined) throw new Unreachable(`${base} answered ${String(response.status)} without a staff password answer`);
      return answer;
    },
    async probe() {
      const response = await call('/api/health');
      if (!response.ok) throw new Unreachable(`${base}/api/health answered ${String(response.status)}`);
      return `cloud: ${base} answers`;
    },
    close: () => Promise.resolve(),
  });
}
