// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WmsRow } from '../stock.ts';
import { t } from '../strings.ts';
import { CorrectAndSignOff } from '../waste-sign-off.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const groupId = '0192a1b2-0000-7000-8000-0000000000e2';
const opened = { stockLocationId: '0192a1b2-0000-7000-8000-00000000c001', movementId: '0192a1b2-0000-7000-8000-0000000c0001', baseUnits: 1_000, baseUnit: 'gram', revision: 1 } as unknown as WmsRow<'waste-records'>;
const refreshed = { ...opened, baseUnits: 500, revision: 4 } as unknown as WmsRow<'waste-records'>;

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

function typeInto(label: string, text: string) {
  const field = [...host.querySelectorAll('label')].find((one) => one.textContent.includes(label));
  const input = host.querySelector<HTMLInputElement>(`#${field?.htmlFor ?? ''}`) ?? field?.querySelector('input') ?? null;
  if (input === null) throw new Error(`no field labelled ${label}`);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('CorrectAndSignOff', () => {
  it('signs off the revision the form opened on, though the list refreshed the waste while it was open', async () => {
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
      if (path.endsWith('/sign-off-waste')) sent.push(JSON.parse(init?.body as string));
      return Promise.resolve(Response.json({ result: { outcome: 'refused', refusal: 'waste changed since reviewed' } }, { status: 200 }));
    });
    const form = (row: WmsRow<'waste-records'>) => <CorrectAndSignOff groupId={groupId} row={row} unit="g" onCancel={() => undefined} onSaved={() => undefined} />;
    act(() => {
      root.render(form(opened));
    });
    typeInto(t.wasteSignOff.quantity('g'), '800');
    typeInto(t.wasteSignOff.reasonForChange, 'Scale read with the tray on');
    act(() => {
      root.render(form(refreshed));
    });
    await act(async () => {
      [...host.querySelectorAll('button')].find((one) => one.textContent === t.wasteSignOff.signOffCorrected)?.click();
      await new Promise((settle) => setTimeout(settle, 0));
    });
    expect(sent).toEqual([{ stockLocationId: opened.stockLocationId, movementId: opened.movementId, revision: 1, baseUnits: 800, reason: 'Scale read with the tray on' }]);
  });
});
