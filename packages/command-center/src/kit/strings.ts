/**
 * The shell's words and the words every page shares, by locale: one object
 * per locale, each annotated with the one interface, so a missing or an
 * extra key, or a function of another shape, does not compile; `byLocale`
 * takes them all and `locale()` picks one. A feature keeps its own words in
 * features/<f>/ui/strings.ts, typed the same way. Copy with a value in it is
 * a function, so word order can differ per language.
 */
import type { RuntimeRefusal } from '@makan/contracts';
import type { NoAnswer } from './api.ts';
import { byLocale } from './locale.ts';

export { LANGUAGE_NAMES, LANGUAGE_SHORT, LOCALES, byLocale, htmlLang, locale, switchLocale, type Locale } from './locale.ts';

/** A wait as a person says it: in whole minutes, rounded up, under an hour and a half; else in hours, to the nearest, so 61 minutes is never said as 2 hours. */
export function waitOf(seconds: number): { readonly minutes: number; readonly hours?: never } | { readonly hours: number; readonly minutes?: never } {
  return seconds < 90 * 60 ? { minutes: Math.max(1, Math.ceil(seconds / 60)) } : { hours: Math.round(seconds / 3600) };
}

export interface KitStrings {
  readonly common: {
    /** The label of a number field's minus button, for a screen reader. */
    readonly stepDown: (label: string) => string;
    /** The label of a number field's plus button, for a screen reader. */
    readonly stepUp: (label: string) => string;
    /** The error summary's heading, over the fields a save stopped on. */
    readonly fixThese: (count: number) => string;
    /** A call that never reached the cloud: the person's connection, which they can check. */
    readonly offline: string;
    /** A call the cloud answered with a fault (a 5xx): ours, never said as the person's connection. */
    readonly ourSide: string;
    /** While a call waits to retry (kit/api.ts): calm, no error, no action asked. */
    readonly reconnecting: string;
    /** The same line once a call has waited STILL_TRYING_AFTER_MS with no connection: what to check. */
    readonly stillTrying: string;
    /** The same line once a call has waited that long on a fault of ours: nothing to check. */
    readonly stillTryingOurSide: string;
    /** While a staff page's file loads, in the frame where the page will be. */
    readonly loading: string;
    /** Too many requests from this network: the real wait, as `waitOf` says it. */
    readonly rateLimited: (seconds: number) => string;
    /** What a customer on a shared network can do meanwhile, said after `rateLimited` on the customer pages. */
    readonly rateLimitedHint: string;
    readonly unexpected: string;
    readonly notFound: string;
    /** A page that failed to draw (kit/boundary.tsx): what the person sees in its place, and the button that loads it again. */
    readonly brokenTitle: string;
    readonly brokenBody: string;
    readonly retry: string;
    /** After a field's label, the word that says it may stay empty: " (optional)". */
    readonly optional: (word: string) => string;
    /** Why the runtime refused a command, whatever the command (RuntimeRefusal): said by `sayRefusal`. */
    readonly refused: { readonly [R in RuntimeRefusal]: string };
  };
  readonly staff: {
    readonly product: string;
    readonly signInTitle: string;
    readonly emailLabel: string;
    readonly passwordLabel: string;
    readonly signIn: string;
    readonly signingIn: string;
    readonly signInFailed: string;
    /** Sign-in tries are spent for now, for the account (cloud/src/auth/staff-accounts.ts) or for the address (cloud/src/http/rate-limit.ts), with the minutes until it may try again. */
    readonly signInHeld: (minutes: number) => string;
    /** The cloud is answering too many sign-ins at once: a 429 with Retry-After 1. */
    readonly signInBusy: string;
    readonly signInMissing: string;
    readonly signOut: string;
    /** An old staff link that names a group the signed-in staff member is not in. */
    readonly otherGroup: string;
    readonly otherGroupBody: string;
    readonly toOwnGroup: string;
  };
  /** A phone field's country list. */
  readonly phone: {
    readonly country: string;
    /** The country button's name: "Country: Malaysia +60". */
    readonly countryNamed: (name: string, dial: string) => string;
    readonly search: string;
    readonly noMatch: string;
  };
  /** The staff frame: the sidebar, the top bar, the phone's tab bar and the status bar. */
  readonly shell: {
    readonly menu: string;
    readonly openMenu: string;
    readonly more: string;
    readonly close: string;
    readonly soon: string;
    readonly home: string;
    readonly kiosk: string;
    readonly kitchen: string;
    readonly reports: string;
    readonly settings: string;
    readonly ask: string;
    readonly askSoon: string;
    readonly account: string;
    readonly signedInAs: string;
    readonly online: string;
    readonly offline: string;
    readonly autoCount: string;
    readonly status: string;
    readonly crumbs: string;
    /** The menu's sections, one an app of the back office (kit/nav-sections.ts); each a button that folds its pages away. */
    readonly sections: { readonly frontOfHouse: string; readonly kitchen: string; readonly warehouse: string; readonly people: string; readonly guests: string; readonly finance: string; readonly setup: string };
    /** The language menu's accessible name; the button shows the language in force, the menu each one in its own words (LANGUAGE_NAMES). */
    readonly switchLanguage: string;
  };
  /** A page slot (kit/slots.tsx): a section whose lines could not be read says so in its place, with its feature's word ("Stock"), and the button that reads it again. */
  readonly slots: {
    readonly couldNotRead: (label: string) => string;
    readonly tryAgain: string;
  };
}

const en: KitStrings = {
  common: {
    stepDown: (label) => `Less: ${label}`,
    stepUp: (label) => `More: ${label}`,
    fixThese: (count) => (count === 1 ? 'Fix 1 thing to save' : `Fix ${String(count)} things to save`),
    offline: 'Could not connect. Check your connection and try again.',
    refused: { 'owner only': 'Only an owner can do this.', 'outside your outlets': 'This is at an outlet you do not manage.', 'outside your stock locations': 'This is at a stock location you do not manage.', 'decided at the station': 'This is done at the station, not here.', 'not in your edition': 'Your edition of Makan does not include this.' },
    ourSide: 'Something went wrong on our side. Please try again in a minute.',
    reconnecting: 'Reconnecting…',
    stillTrying: 'Still trying. Check your Wi-Fi or mobile data.',
    stillTryingOurSide: 'Still trying. This is taking longer than usual.',
    loading: 'Loading…',
    rateLimited: (seconds) => {
      const wait = waitOf(seconds);
      const said = wait.hours !== undefined ? `${String(wait.hours)} ${wait.hours === 1 ? 'hour' : 'hours'}` : `${String(wait.minutes)} ${wait.minutes === 1 ? 'minute' : 'minutes'}`;
      return `Too many tries from this network. Try again in ${said}.`;
    },
    rateLimitedHint: 'On shared Wi-Fi? Switch to mobile data, or ask the staff.',
    unexpected: 'Something went wrong on our side. Please try again.',
    notFound: 'This page does not exist.',
    brokenTitle: 'Something went wrong',
    brokenBody: 'This page could not open. Try again.',
    retry: 'Retry',
    optional: (word) => ` (${word})`,
  },
  staff: {
    product: 'Command center',
    signInTitle: 'Sign in',
    emailLabel: 'Email',
    passwordLabel: 'Password',
    signIn: 'Sign in',
    signingIn: 'Signing in',
    otherGroup: 'This link is for another group',
    otherGroupBody: 'You are signed in to a different group, so this page is not shown.',
    toOwnGroup: 'Go to your group',
    signInFailed: 'Wrong email or password.',
    signInHeld: (minutes) => `Too many sign-in tries. Try again in ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}.`,
    signInBusy: 'Busy right now. Try again in a moment.',
    signInMissing: 'Enter your email and password.',
    signOut: 'Sign out',
  },
  phone: {
    country: 'Country',
    countryNamed: (name, dial) => `Country: ${name} ${dial}`,
    search: 'Search countries',
    noMatch: 'No country matches.',
  },
  shell: {
    menu: 'Menu',
    openMenu: 'Open the menu',
    more: 'More',
    close: 'Close',
    soon: 'Soon',
    home: 'Home',
    kiosk: 'Kiosk',
    kitchen: 'Kitchen',
    reports: 'Reports',
    settings: 'Settings',
    ask: 'Ask or search',
    askSoon: 'Ask or search: coming soon',
    account: 'Account',
    signedInAs: 'Signed in as',
    online: 'Online',
    offline: 'Offline',
    autoCount: 'AutoCount sync',
    status: 'Status',
    crumbs: 'Where you are',
    sections: { frontOfHouse: 'Front of house (POS)', kitchen: 'Kitchen (KDS)', warehouse: 'Warehouse', people: 'People', guests: 'Guests', finance: 'Finance', setup: 'Setup' },
    switchLanguage: 'Switch language',
  },
  slots: {
    couldNotRead: (label) => `Could not read ${label}`,
    tryAgain: 'Try again',
  },
};


const zh: KitStrings = {
  common: {
    stepDown: (label) => `减少：${label}`,
    stepUp: (label) => `增加：${label}`,
    fixThese: (count) => `请先修正 ${String(count)} 项再保存`,
    offline: '无法连接。请检查网络后重试。',
    refused: { 'owner only': '只有东主可以执行此操作。', 'outside your outlets': '这属于您不管理的门店。', 'outside your stock locations': '这属于您不管理的库存地点。', 'decided at the station': '此操作须在终端上完成，不能在这里进行。', 'not in your edition': '您的 Makan 版本不包含此功能。' },
    ourSide: '抱歉，系统出现问题。请一分钟后重试。',
    reconnecting: '正在重新连接…',
    stillTrying: '仍在尝试。请检查 Wi-Fi 或移动数据。',
    stillTryingOurSide: '仍在尝试，所需时间比平时长。',
    loading: '加载中…',
    rateLimited: (seconds) => {
      const wait = waitOf(seconds);
      return `此网络的尝试次数过多。请 ${wait.hours !== undefined ? `${String(wait.hours)} 小时` : `${String(wait.minutes)} 分钟`}后重试。`;
    },
    rateLimitedHint: '在用公共 Wi-Fi？请换用移动数据，或询问店员。',
    unexpected: '抱歉，系统出现问题。请重试。',
    notFound: '此页面不存在。',
    brokenTitle: '出现问题',
    brokenBody: '此页面无法打开，请重试。',
    retry: '重试',
    optional: (word) => `（${word}）`,
  },
  staff: {
    product: '管理中心',
    signInTitle: '登录',
    emailLabel: '电邮',
    passwordLabel: '密码',
    signIn: '登录',
    signingIn: '登录中',
    otherGroup: '此链接属于另一个集团',
    otherGroupBody: '您登录的是另一个集团，因此无法显示此页面。',
    toOwnGroup: '前往您的集团',
    signInFailed: '电邮或密码不正确。',
    signInHeld: (minutes) => `登录尝试次数过多。请 ${String(minutes)} 分钟后重试。`,
    signInBusy: '系统繁忙，请稍后重试。',
    signInMissing: '请输入电邮和密码。',
    signOut: '登出',
  },
  phone: {
    country: '国家',
    countryNamed: (name, dial) => `国家：${name} ${dial}`,
    search: '搜索国家',
    noMatch: '没有匹配的国家。',
  },
  shell: {
    menu: '菜单',
    openMenu: '打开菜单',
    more: '更多',
    close: '关闭',
    soon: '敬请期待',
    home: '首页',
    kiosk: '自助点餐机',
    kitchen: '厨房',
    reports: '报表',
    settings: '设置',
    ask: '提问或搜索',
    askSoon: '提问或搜索：即将推出',
    account: '账户',
    signedInAs: '已登录账户',
    online: '在线',
    offline: '离线',
    autoCount: 'AutoCount 同步',
    status: '状态',
    crumbs: '当前位置',
    sections: { frontOfHouse: '前台 (POS)', kitchen: '厨房 (KDS)', warehouse: '仓库', people: '员工', guests: '顾客', finance: '财务', setup: '管理' },
    switchLanguage: '切换语言',
  },
  slots: {
    couldNotRead: (label) => `无法读取${label}`,
    tryAgain: '重试',
  },
};

const ms: KitStrings = {
  common: {
    stepDown: (label) => `Kurang: ${label}`,
    stepUp: (label) => `Lebih: ${label}`,
    fixThese: (count) => `Betulkan ${String(count)} perkara untuk simpan`,
    offline: 'Tidak dapat disambungkan. Sila semak sambungan anda dan cuba lagi.',
    refused: { 'owner only': 'Hanya pemilik boleh melakukan ini.', 'outside your outlets': 'Ini di cawangan yang bukan di bawah urusan anda.', 'outside your stock locations': 'Ini di lokasi stok yang bukan di bawah urusan anda.', 'decided at the station': 'Ini dilakukan di stesen, bukan di sini.', 'not in your edition': 'Edisi Makan anda tidak merangkumi ini.' },
    ourSide: 'Maaf, berlaku masalah di pihak kami. Sila cuba lagi dalam seminit.',
    reconnecting: 'Menyambung semula…',
    stillTrying: 'Masih mencuba. Sila semak Wi-Fi atau data mudah alih anda.',
    stillTryingOurSide: 'Masih mencuba. Proses ini mengambil masa lebih lama daripada biasa.',
    loading: 'Memuatkan…',
    rateLimited: (seconds) => {
      const wait = waitOf(seconds);
      return `Terlalu banyak cubaan dari rangkaian ini. Sila cuba lagi dalam ${wait.hours !== undefined ? `${String(wait.hours)} jam` : `${String(wait.minutes)} minit`}.`;
    },
    rateLimitedHint: 'Guna Wi-Fi awam? Tukar ke data mudah alih, atau tanya staf.',
    unexpected: 'Maaf, berlaku masalah di pihak kami. Sila cuba lagi.',
    notFound: 'Halaman ini tidak wujud.',
    brokenTitle: 'Berlaku masalah',
    brokenBody: 'Halaman ini tidak dapat dibuka. Sila cuba lagi.',
    retry: 'Cuba lagi',
    optional: (word) => ` (${word})`,
  },
  staff: {
    product: 'Pusat kawalan',
    signInTitle: 'Log masuk',
    emailLabel: 'E-mel',
    passwordLabel: 'Kata laluan',
    signIn: 'Log masuk',
    signingIn: 'Sedang log masuk',
    signInFailed: 'E-mel atau kata laluan tidak betul.',
    signInHeld: (minutes) => `Terlalu banyak cubaan log masuk. Sila cuba lagi dalam ${String(minutes)} minit.`,
    signInBusy: 'Sistem sedang sibuk. Sila cuba semula sebentar lagi.',
    signInMissing: 'Sila masukkan e-mel dan kata laluan anda.',
    signOut: 'Log keluar',
    otherGroup: 'Pautan ini untuk kumpulan lain',
    otherGroupBody: 'Halaman ini tidak dipaparkan kerana anda telah log masuk ke kumpulan lain.',
    toOwnGroup: 'Pergi ke kumpulan anda',
  },
  phone: {
    country: 'Negara',
    countryNamed: (name, dial) => `Negara: ${name} ${dial}`,
    search: 'Cari negara',
    noMatch: 'Tiada negara yang sepadan.',
  },
  shell: {
    menu: 'Menu',
    openMenu: 'Buka menu',
    more: 'Lagi',
    close: 'Tutup',
    soon: 'Akan Datang',
    home: 'Utama',
    kiosk: 'Kiosk',
    kitchen: 'Dapur',
    reports: 'Laporan',
    settings: 'Tetapan',
    ask: 'Tanya atau cari',
    askSoon: 'Tanya atau cari: akan datang',
    account: 'Akaun',
    signedInAs: 'Log masuk sebagai',
    online: 'Dalam talian',
    offline: 'Luar talian',
    autoCount: 'Penyegerakan AutoCount',
    status: 'Status',
    crumbs: 'Lokasi anda',
    sections: { frontOfHouse: 'Kaunter (POS)', kitchen: 'Dapur (KDS)', warehouse: 'Gudang', people: 'Kakitangan', guests: 'Pelanggan', finance: 'Kewangan', setup: 'Persediaan' },
    switchLanguage: 'Tukar bahasa',
  },
  slots: {
    couldNotRead: (label) => `Tidak dapat membaca ${label}`,
    tryAgain: 'Cuba lagi',
  },
};

export const strings: KitStrings = byLocale({ en, zh, ms });

/** What a page says when the runtime refused an issue for a reason of its own, not one the command declares (kit/issuer.ts `IssueRefusal`). */
export function sayRefusal(refusal: RuntimeRefusal): string {
  return strings.common.refused[refusal];
}

/** What a page says when a call got no answer (kit/api.ts `Unanswered`): to check the connection only when the call never reached the cloud; a fault of ours is said as ours. */
export function sayNoAnswer(unanswered: { readonly why: NoAnswer }): string {
  return unanswered.why === 'our side' ? strings.common.ourSide : strings.common.offline;
}
