import { adb, sleep } from './android.ts';

const OPEN_TIMEOUT_MS = 30_000;
const EVALUATE_TIMEOUT_MS = 10_000;

/**
 * The page open in the station's Chrome, read through its DevTools socket
 * (`adb forward` to localabstract:chrome_devtools_remote). Chrome shows its page
 * to uiautomator only while an accessibility service runs, which the emulator
 * has none of, so the walk reads the page here and acts through `adb shell
 * input`: it finds a control by the name a person reads, and gets where it sits.
 */
export interface Control {
  /** The control's box in CSS pixels of the viewport. */
  readonly rect: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  readonly devicePixelRatio: number;
}

export interface Page {
  /** The visible control whose accessible name is `name` (aria-label, its label, or its text), or undefined. */
  find(name: string): Promise<Control | undefined>;
  url(): Promise<string>;
  close(): void;
}

/** The page Chrome shows for `origin`, once Chrome (just started by openInChrome) has opened it. */
export async function openPage(origin: string): Promise<Page> {
  const port = Number(adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote').trim());
  const socket = new WebSocket(await pageSocket(port, origin));
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let next = 0;
  let lost: Error | undefined;
  const waiting = new Map<number, { readonly resolve: (result: unknown) => void; readonly reject: (error: Error) => void }>();
  socket.addEventListener('message', (event: MessageEvent) => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: { result?: { value?: unknown } } };
    if (message.id !== undefined) waiting.get(message.id)?.resolve(message.result?.result?.value);
  });
  const lose = () => {
    lost ??= new Error("the station's Chrome closed its DevTools socket");
    for (const { reject } of waiting.values()) reject(lost);
  };
  socket.addEventListener('close', lose);
  socket.addEventListener('error', lose);
  const evaluate = (expression: string) =>
    new Promise<unknown>((resolve, reject) => {
      if (lost !== undefined) {
        reject(lost);
        return;
      }
      next += 1;
      const id = next;
      const timer = setTimeout(() => {
        waiting.get(id)?.reject(new Error(`the station's Chrome did not answer in ${String(EVALUATE_TIMEOUT_MS / 1000)} s`));
      }, EVALUATE_TIMEOUT_MS);
      const settle = () => {
        clearTimeout(timer);
        waiting.delete(id);
      };
      waiting.set(id, {
        resolve: (result) => {
          settle();
          resolve(result);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    });
  return {
    find: async (name) => (await evaluate(`(${LOCATE})(${JSON.stringify(name)})`)) as Control | undefined,
    url: async () => (await evaluate('location.href')) as string,
    close: () => {
      socket.close();
      adb('forward', '--remove', `tcp:${String(port)}`);
    },
  };
}

async function pageSocket(port: number, origin: string): Promise<string> {
  const deadline = Date.now() + OPEN_TIMEOUT_MS;
  for (;;) {
    try {
      const targets = (await (await fetch(`http://127.0.0.1:${String(port)}/json`)).json()) as readonly { type: string; url: string; webSocketDebuggerUrl?: string }[];
      const found = targets.find((target) => target.type === 'page' && target.url.startsWith(origin))?.webSocketDebuggerUrl;
      if (found !== undefined) return found;
    } catch {
      // Chrome is still starting: its DevTools socket does not answer yet.
    }
    if (Date.now() > deadline) throw new Error(`the station's Chrome opened no page on ${origin} in ${String(OPEN_TIMEOUT_MS / 1000)} s`);
    await sleep(500);
  }
}

/** Runs in the page (a string: this project has no DOM types): the first visible interactive element named by the argument. */
const LOCATE = `(name) => {
  const named = (element) => [element.getAttribute('aria-label'), element.labels?.[0]?.textContent, element.textContent].map((text) => text?.trim() ?? '').includes(name);
  for (const element of document.querySelectorAll('button, a, input, textarea, select, [role]')) {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0 && named(element)) {
      return { rect: { left: box.left, top: box.top, width: box.width, height: box.height }, devicePixelRatio: window.devicePixelRatio };
    }
  }
  return undefined;
}`;

/** Where a control's centre is on the screen, given the top-left of Chrome's page area in screen pixels. */
export function onScreen(control: Control, page: { readonly left: number; readonly top: number }): { readonly x: number; readonly y: number } {
  const { rect, devicePixelRatio: ratio } = control;
  return { x: Math.round(page.left + (rect.left + rect.width / 2) * ratio), y: Math.round(page.top + (rect.top + rect.height / 2) * ratio) };
}
