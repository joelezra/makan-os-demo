import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askBeforeLeaving, navigate, subscribe } from '../router.ts';

/**
 * A page that asks before leaving (the cash card file, given once) keeps the
 * person on it when they say no, whether the app moves (a menu link) or the
 * browser does (the back button). A browser of one tab: its address, its
 * history entries, and the popstate it fires when the back button is pressed.
 */
class Browser extends EventTarget {
  readonly confirm = vi.fn<(question: string) => boolean>();
  readonly entries: string[] = ['/members'];
  at = 0;
  readonly location = { pathname: '/members', search: '', hash: '' };
  readonly history = {
    pushState: (_state: unknown, _title: string, to: string) => {
      this.entries.splice(this.at + 1, Infinity, to);
      this.at += 1;
      this.show();
    },
    replaceState: (_state: unknown, _title: string, to: string) => {
      this.entries[this.at] = to;
      this.show();
    },
  };

  scrollTo(): void {}

  back(): void {
    this.at -= 1;
    this.show();
    this.dispatchEvent(new Event('popstate'));
  }

  get address(): string {
    return this.location.pathname + this.location.search;
  }

  private show(): void {
    const url = new URL(this.entries[this.at] ?? '/', 'http://shop.test');
    Object.assign(this.location, { pathname: url.pathname, search: url.search, hash: url.hash });
  }
}

let browser: Browser;
let told: number;
let release: (() => void)[];

beforeEach(() => {
  browser = new Browser();
  vi.stubGlobal('window', browser);
  vi.stubGlobal('location', browser.location);
  vi.stubGlobal('history', browser.history);
  told = 0;
  release = [
    subscribe(() => {
      told += 1;
    }),
  ];
});

afterEach(() => {
  for (const done of release) done();
  vi.unstubAllGlobals();
});

describe('askBeforeLeaving', () => {
  it('lets the app move without a question while no page asks', () => {
    navigate('/campaigns');
    expect(browser.address).toBe('/campaigns');
    expect(told).toBe(1);
    expect(browser.confirm).not.toHaveBeenCalled();
  });

  it('asks before navigate moves, stays on a no and moves on a yes', () => {
    navigate('/campaigns?campaign=c1');
    release.push(askBeforeLeaving('Leave without the file?'));
    told = 0;

    browser.confirm.mockReturnValueOnce(false);
    navigate('/members');
    expect(browser.confirm).toHaveBeenCalledWith('Leave without the file?');
    expect(browser.address).toBe('/campaigns?campaign=c1');
    expect(browser.entries).toEqual(['/members', '/campaigns?campaign=c1']);
    expect(told).toBe(0);

    browser.confirm.mockReturnValueOnce(true);
    navigate('/members');
    expect(browser.address).toBe('/members');
    expect(told).toBe(1);
  });

  it('asks when the back button is pressed, and on a no puts the page address back without telling the app', () => {
    navigate('/campaigns?campaign=c1');
    release.push(askBeforeLeaving('Leave without the file?'));
    told = 0;

    browser.confirm.mockReturnValueOnce(false);
    browser.back();
    expect(browser.confirm).toHaveBeenCalledWith('Leave without the file?');
    expect(browser.address).toBe('/campaigns?campaign=c1');
    expect(told).toBe(0);

    browser.confirm.mockReturnValueOnce(true);
    browser.back();
    expect(browser.address).toBe('/members');
    expect(told).toBe(1);
  });

  it('asks nothing once released, and a back press that stays on the address (a layer closing) asks nothing', () => {
    navigate('/campaigns');
    const done = askBeforeLeaving('Leave without the file?');
    browser.history.pushState({ layer: 'sheet' }, '', '/campaigns');
    browser.back();
    expect(browser.confirm).not.toHaveBeenCalled();

    done();
    browser.back();
    navigate('/members');
    expect(browser.confirm).not.toHaveBeenCalled();
    expect(browser.address).toBe('/members');
  });
});
