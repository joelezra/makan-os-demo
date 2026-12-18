import type { Board, Run, RunRequest } from '../src/contract.ts';

export class SignedOut extends Error {}

export class ManagersOnly extends Error {}

const API = '/__showroom/api';

async function call(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`${API}${path}`, { ...init, credentials: 'same-origin' });
  if (response.status === 401) throw new SignedOut();
  if (response.status === 403) throw new ManagersOnly();
  if (!response.ok) throw new Error(`the showroom answered ${String(response.status)}`);
  return response;
}

export async function fetchBoard(since: string): Promise<Board> {
  const query = since === '' ? '' : `?${new URLSearchParams({ since }).toString()}`;
  return (await (await call(`/board${query}`)).json()) as Board;
}

export async function checkAgain(): Promise<void> {
  await call('/verify', { method: 'POST' });
}

export async function startRun(request: RunRequest): Promise<string> {
  const answer = await call('/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  return ((await answer.json()) as { id: string }).id;
}

export async function fetchRun(id: string): Promise<Run> {
  return (await (await call(`/runs/${encodeURIComponent(id)}`)).json()) as Run;
}

export const videoUrl = (file: string) => `${API}/videos/${encodeURIComponent(file)}`;

export const screenshotUrl = (run: string, file: string) => `${API}/runs/${encodeURIComponent(run)}/${encodeURIComponent(file)}`;
