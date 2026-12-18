import { byLocale } from '../locale.ts';

/** The ordering site shell's own words, by locale; a feature's site pages keep theirs in features/<f>/ui/strings.ts. */
export interface SiteStrings {
  /** A path the site has no page for. */
  readonly notHereTitle: string;
  readonly notHereLead: string;
  /** A page that failed to draw (SiteBoundary), and the button that loads it again. */
  readonly brokenTitle: string;
  readonly brokenLead: string;
  readonly retry: string;
}

const en: SiteStrings = {
  notHereTitle: 'Nothing to order here',
  notHereLead: 'Open the ordering link from your restaurant to start an order.',
  brokenTitle: 'Something went wrong',
  brokenLead: 'This page did not load. Try again.',
  retry: 'Try again',
};

const zh: SiteStrings = {
  notHereTitle: '这里没有可点的餐',
  notHereLead: '请打开餐厅提供的点餐链接开始点餐。',
  brokenTitle: '出了点问题',
  brokenLead: '此页面未能加载，请重试。',
  retry: '重试',
};

const ms: SiteStrings = {
  notHereTitle: 'Tiada pesanan di sini',
  notHereLead: 'Buka pautan pesanan daripada restoran anda untuk mula memesan.',
  brokenTitle: 'Ada masalah',
  brokenLead: 'Halaman ini tidak dapat dimuatkan. Cuba lagi.',
  retry: 'Cuba lagi',
};

export const siteStrings: SiteStrings = byLocale({ en, zh, ms });
