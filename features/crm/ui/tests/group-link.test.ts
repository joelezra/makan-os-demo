import { afterEach, expect, it } from 'vitest';
import { defineRoutes } from '@makan/contracts/client';
import { bindPages, composeRoutes, loadHost } from '@makan/command-center/kit';
import { routes } from '../../domain/values.ts';
import { ui } from '../index.ts';

/**
 * A customer page's link names its group in small letters. Any other spelling
 * of it matches no page, so the shell shows "This page does not exist."
 * (packages/command-center/src/app.tsx) and the customer is not left on a page
 * whose every call the cloud refuses (Joel, 2026-12-01).
 */
const groupId = '0192a1b2-0000-7000-8000-00000000000c';
const ODD = [groupId.toUpperCase(), groupId.replace('a', 'A'), groupId.replace(/c$/, 'C')];
const customerPages = Object.values(routes).filter((route) => route.access === 'public');
const pathOf = (path: string, group: string) => path.replace(':groupId', group);
// Another feature holds the staff home; the shell refuses a composition without one.
const staffHome = bindPages(defineRoutes({ home: { path: '/staff-home', access: 'staff', staffHome: true, intent: 'x' } }), { home: () => Promise.resolve({ default: () => null }) });

afterEach(async () => {
  await loadHost(() => Promise.resolve(null));
});

it('a customer page opened through a link that is not in small letters is the not-found page', async () => {
  expect(customerPages.map(({ path }) => path).sort()).toEqual(['/cashback/:groupId', '/join/:groupId', '/m/:groupId', '/privacy/:groupId', '/v/:groupId']);
  const opened: string[] = [];
  // On the product's host, then on the group's own.
  for (const host of [null, groupId]) {
    await loadHost(() => Promise.resolve(host));
    const pages = composeRoutes([ui, staffHome], []);
    for (const { path } of customerPages) {
      expect(pages.match(pathOf(path, groupId))).toMatchObject({ route: { path }, params: { groupId } });
      opened.push(...ODD.map((odd) => pathOf(path, odd)).filter((odd) => pages.match(odd) !== undefined));
    }
    if (host !== null) expect(pages.match('/join')?.params).toEqual({ groupId });
  }
  expect(opened).toEqual([]);
});
