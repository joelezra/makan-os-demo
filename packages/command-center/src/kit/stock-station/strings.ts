import { byLocale } from '../locale.ts';
import type { PairingNote } from './binding.ts';

/** The stock station app shell's own words, by locale; a feature's pages keep theirs in features/<f>/ui. */
export interface StockStationStrings {
  /** The app's name, the title of its pairing screen. */
  readonly title: string;
  /** Under the pairing QR. */
  readonly pairLead: string;
  readonly pairCode: string;
  readonly pairNote: Readonly<Record<PairingNote, string>>;
  /** A phone the cloud no longer knows as a station (unbound in the command centre). */
  readonly unboundTitle: string;
  readonly unboundLead: string;
  readonly pairAgain: string;
  /** Where the phone is, as the page says it. */
  readonly whereReading: string;
  readonly whereRefused: string;
  readonly whereUnavailable: string;
  readonly whereFound: (metres: number) => string;
  /** A path the app has no page for, and a page that failed to draw. */
  readonly notHereTitle: string;
  readonly notHereLead: string;
  readonly brokenTitle: string;
  readonly brokenLead: string;
  readonly retry: string;
}

const en: StockStationStrings = {
  title: 'Stock phone',
  pairLead: 'Scan this with the command centre to authorise this phone',
  pairCode: 'Pairing QR for this phone',
  pairNote: {
    waiting: 'In the command centre, open Stations, add a stock phone and scan this QR.',
    'new code': 'That QR was scanned too long ago. Scan this new one.',
    'not a stock station': 'That scan set this phone up as another kind of station. Add it as a stock phone and scan this QR.',
    'too many tries': 'Too many tries from this network. This phone will ask again shortly.',
    'no connection': 'No connection. This phone keeps trying.',
  },
  unboundTitle: 'This phone is no longer authorised',
  unboundLead: 'It was taken off its station in the command centre. Pair it again to keep recording.',
  pairAgain: 'Pair this phone again',
  whereReading: 'Finding where this phone is…',
  whereRefused: 'Location is off for this page. Turn it on in Settings, Safari, Location.',
  whereUnavailable: 'This phone cannot find its location right now.',
  whereFound: (metres) => `Location found, to within ${String(metres)} m`,
  notHereTitle: 'Nothing here',
  notHereLead: 'Open the stock phone from its home screen icon.',
  brokenTitle: 'Something went wrong',
  brokenLead: 'This page did not load. Try again.',
  retry: 'Try again',
};

const zh: StockStationStrings = {
  title: '库存手机',
  pairLead: '请用指挥中心扫描此码，授权这部手机',
  pairCode: '这部手机的配对二维码',
  pairNote: {
    waiting: '在指挥中心打开“站点”，添加库存手机并扫描此二维码。',
    'new code': '该二维码扫描时间过久，请扫描这个新的二维码。',
    'not a stock station': '该扫描把这部手机设为了其他类型的站点。请将它添加为库存手机并扫描此二维码。',
    'too many tries': '此网络尝试次数过多，手机稍后会再次询问。',
    'no connection': '没有网络连接，手机会继续尝试。',
  },
  unboundTitle: '这部手机已不再获授权',
  unboundLead: '它已在指挥中心从站点上移除。请重新配对以继续记录。',
  pairAgain: '重新配对这部手机',
  whereReading: '正在查找手机位置…',
  whereRefused: '此页面的定位已关闭。请在 设置 > Safari > 位置 中开启。',
  whereUnavailable: '手机暂时无法获取位置。',
  whereFound: (metres) => `已获取位置，误差 ${String(metres)} 米以内`,
  notHereTitle: '这里没有内容',
  notHereLead: '请从主屏幕图标打开库存手机。',
  brokenTitle: '出了点问题',
  brokenLead: '此页面未能加载，请重试。',
  retry: '重试',
};

const ms: StockStationStrings = {
  title: 'Telefon stok',
  pairLead: 'Imbas ini dengan pusat arahan untuk membenarkan telefon ini',
  pairCode: 'QR berpasangan untuk telefon ini',
  pairNote: {
    waiting: 'Di pusat arahan, buka Stesen, tambah telefon stok dan imbas QR ini.',
    'new code': 'QR itu diimbas terlalu lama dahulu. Imbas QR baharu ini.',
    'not a stock station': 'Imbasan itu menetapkan telefon ini sebagai stesen jenis lain. Tambahkannya sebagai telefon stok dan imbas QR ini.',
    'too many tries': 'Terlalu banyak cubaan dari rangkaian ini. Telefon ini akan bertanya semula sebentar lagi.',
    'no connection': 'Tiada sambungan. Telefon ini terus mencuba.',
  },
  unboundTitle: 'Telefon ini tidak lagi dibenarkan',
  unboundLead: 'Ia telah dikeluarkan daripada stesennya di pusat arahan. Pasangkan semula untuk terus merekod.',
  pairAgain: 'Pasangkan semula telefon ini',
  whereReading: 'Mencari lokasi telefon ini…',
  whereRefused: 'Lokasi dimatikan untuk halaman ini. Hidupkan di Tetapan, Safari, Lokasi.',
  whereUnavailable: 'Telefon ini tidak dapat mencari lokasinya sekarang.',
  whereFound: (metres) => `Lokasi ditemui, dalam lingkungan ${String(metres)} m`,
  notHereTitle: 'Tiada apa-apa di sini',
  notHereLead: 'Buka telefon stok daripada ikon skrin utama.',
  brokenTitle: 'Ada masalah',
  brokenLead: 'Halaman ini tidak dapat dimuatkan. Cuba lagi.',
  retry: 'Cuba lagi',
};

export const stockStationStrings: StockStationStrings = byLocale({ en, zh, ms });
