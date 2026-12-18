import { byLocale } from '@makan/command-center/kit';
import type { CardReleaseReason, VoucherReleaseReason } from '../domain/index.ts';
import type { GivenStatus, GivenType } from './given-rows.ts';

type WhyKindOrPrinted = 'joined' | 'entered' | 'drawn' | 'card' | 'referral' | 'referred' | 'audience' | 'game' | 'printed';

type Column = 'type' | 'reference' | 'member' | 'memberNumber' | 'phone' | 'campaign' | 'how' | 'given' | 'validUntil' | 'status' | 'usedAt' | 'usedOn' | 'receipt';

interface GivenVouchersStrings {
  readonly title: string;
  readonly summary: (shown: string, all: string) => string;
  readonly loading: string;
  readonly loadFailed: string;
  readonly retry: string;
  readonly refresh: string;
  readonly notAllowed: string;
  readonly search: string;
  readonly phoneNotFound: string;
  readonly filters: {
    readonly label: string;
    readonly clear: string;
    readonly done: (count: string) => string;
    readonly type: string;
    readonly status: string;
    readonly givenFrom: string;
    readonly givenUntil: string;
    readonly all: string;
  };
  readonly noneGiven: string;
  readonly noMatch: string;
  readonly showMore: string;
  readonly open: (reference: string) => string;
  readonly noValue: string;
  readonly noEnd: string;
  readonly erased: string;
  readonly memberNumber: (memberNumber: string) => string;
  readonly columns: Readonly<Record<Column, string>>;
  readonly types: Readonly<Record<GivenType, string>>;
  readonly statuses: Readonly<Record<GivenStatus, string>>;
  readonly how: Readonly<Record<WhyKindOrPrinted, string>>;
  readonly details: string;
  readonly history: string;
  readonly steps: {
    readonly issued: string;
    readonly viewed: string;
    readonly revised: string;
    readonly printed: string;
    readonly voided: string;
    readonly held: (station: string, outlet: string) => string;
    readonly released: (station: string, reason: string) => string;
    readonly holdLapsed: (station: string) => string;
    readonly redeemed: (outlet: string) => string;
    readonly redeemedAgain: (outlet: string) => string;
    readonly receipt: (receipt: string, discount: string) => string;
    readonly revoked: (reason: string) => string;
    readonly lapsed: string;
  };
  readonly releaseReasons: Readonly<Record<VoucherReleaseReason | CardReleaseReason, string>>;
  readonly export: {
    readonly label: string;
    readonly busy: string;
    readonly failed: string;
    readonly fileName: (today: string) => string;
    readonly done: (count: string) => string;
  };
}

const en: GivenVouchersStrings = {
  title: 'Given vouchers',
  summary: (shown, all) => `${shown} of ${all} vouchers given`,
  loading: 'Loading the vouchers given…',
  loadFailed: 'The vouchers given could not be loaded.',
  retry: 'Try again',
  refresh: 'Refresh',
  notAllowed: 'Only the owner and the operations manager see every voucher given. To find one member’s vouchers, use Find a member on the Members page.',
  search: 'Reference, member number or phone',
  phoneNotFound: 'No member has that phone.',
  filters: {
    label: 'Filters',
    clear: 'Clear',
    done: (count) => `Show ${count}`,
    type: 'Type',
    status: 'Status',
    givenFrom: 'Given from',
    givenUntil: 'Given until',
    all: 'All',
  },
  noneGiven: 'No voucher has been given yet.',
  noMatch: 'No voucher given matches.',
  showMore: 'Show more',
  open: (reference) => `Open voucher ${reference}`,
  noValue: '—',
  noEnd: 'No end',
  erased: 'Erased',
  memberNumber: (memberNumber) => `#${memberNumber}`,
  columns: {
    type: 'Type',
    reference: 'Reference',
    member: 'Member',
    memberNumber: 'Member number',
    phone: 'Phone',
    campaign: 'Campaign',
    how: 'How given',
    given: 'Given',
    validUntil: 'Valid until',
    status: 'Status',
    usedAt: 'Used at',
    usedOn: 'Used on',
    receipt: 'Receipt',
  },
  types: {
    'member voucher': 'Member voucher',
    'cash voucher card': 'Cash voucher card',
  },
  statuses: {
    usable: 'Usable',
    held: 'Held at a kiosk',
    used: 'Used',
    cancelled: 'Cancelled',
    expired: 'Expired',
  },
  how: {
    joined: 'On joining',
    entered: 'Event QR',
    drawn: 'Voucher station',
    card: 'Claim card',
    referral: 'Invite reward',
    referred: 'Joined by invite',
    audience: 'Sent to a segment',
    game: 'Game prize',
    printed: 'Printed card',
  },
  details: 'Details',
  history: 'History',
  steps: {
    issued: 'Given',
    viewed: 'Seen by the member',
    revised: 'Moved to its offer’s new terms',
    printed: 'Printed',
    voided: 'Voided',
    held: (station, outlet) => `Held by an order at ${station}, ${outlet}`,
    released: (station, reason) => `Let go at ${station}: ${reason}`,
    holdLapsed: (station) => `Hold at ${station} lapsed`,
    redeemed: (outlet) => `Used at ${outlet}`,
    redeemedAgain: (outlet) => `Used again at ${outlet}`,
    receipt: (receipt, discount) => `Receipt ${receipt}, ${discount} off`,
    revoked: (reason) => `Cancelled: ${reason}`,
    lapsed: 'Expired unused',
  },
  releaseReasons: {
    'started over': 'the order started over',
    idle: 'the kiosk went idle',
    'day closed': 'the business day closed',
    'payment not completed': 'payment was not completed',
    removed: 'taken off the order',
    'e-voucher picked': 'a member voucher was picked instead',
    'card picked': 'a cash voucher card was picked instead',
    'no link at checkout': 'no internet at checkout',
    'hold refused': 'the hold was refused',
    'order type changed': 'the order type changed',
    'not used on the bill': 'not used on the bill',
  },
  export: {
    label: 'Export',
    busy: 'Exporting…',
    failed: 'The export failed. Nothing was saved.',
    fileName: (today) => `given-vouchers-${today}`,
    done: (count) => `${count} vouchers exported`,
  },
};

const zh: GivenVouchersStrings = {
  title: '已发优惠券',
  summary: (shown, all) => `已发 ${all} 张优惠券，显示 ${shown} 张`,
  loading: '正在载入已发优惠券…',
  loadFailed: '无法载入已发优惠券。',
  retry: '重试',
  refresh: '刷新',
  notAllowed: '只有店主和营运经理可以查看所有已发优惠券。要查一位会员的优惠券，请在会员页面使用“查找会员”。',
  search: '参考号、会员号或电话',
  phoneNotFound: '没有会员使用这个电话。',
  filters: {
    label: '筛选',
    clear: '清除',
    done: (count) => `显示 ${count} 张`,
    type: '类型',
    status: '状态',
    givenFrom: '发出日期从',
    givenUntil: '发出日期至',
    all: '全部',
  },
  noneGiven: '还没有发出任何优惠券。',
  noMatch: '没有符合的已发优惠券。',
  showMore: '显示更多',
  open: (reference) => `打开优惠券 ${reference}`,
  noValue: '—',
  noEnd: '无期限',
  erased: '已删除',
  memberNumber: (memberNumber) => `#${memberNumber}`,
  columns: {
    type: '类型',
    reference: '参考号',
    member: '会员',
    memberNumber: '会员号',
    phone: '电话',
    campaign: '活动',
    how: '发放方式',
    given: '发出日期',
    validUntil: '有效期至',
    status: '状态',
    usedAt: '使用门店',
    usedOn: '使用日期',
    receipt: '收据',
  },
  types: { 'member voucher': '会员优惠券', 'cash voucher card': '现金券卡' },
  statuses: {
    usable: '可使用',
    held: '自助机占用中',
    used: '已使用',
    cancelled: '已取消',
    expired: '已过期',
  },
  how: {
    joined: '加入时',
    entered: '活动二维码',
    drawn: '优惠券机',
    card: '领取卡',
    referral: '邀请奖励',
    referred: '受邀加入',
    audience: '发给客群',
    game: '游戏奖品',
    printed: '印制卡',
  },
  details: '详情',
  history: '记录',
  steps: {
    issued: '已发出',
    viewed: '会员已查看',
    revised: '改用优惠的新条款',
    printed: '已印制',
    voided: '已作废',
    held: (station, outlet) => `${outlet} ${station} 的订单占用`,
    released: (station, reason) => `${station} 已释放：${reason}`,
    holdLapsed: (station) => `${station} 的占用已失效`,
    redeemed: (outlet) => `在 ${outlet} 使用`,
    redeemedAgain: (outlet) => `在 ${outlet} 再次使用`,
    receipt: (receipt, discount) => `收据 ${receipt}，折扣 ${discount}`,
    revoked: (reason) => `已取消：${reason}`,
    lapsed: '过期未用',
  },
  releaseReasons: {
    'started over': '订单重新开始',
    idle: '自助机闲置',
    'day closed': '营业日已结束',
    'payment not completed': '付款未完成',
    removed: '已从订单移除',
    'e-voucher picked': '改选了会员优惠券',
    'card picked': '改选了现金券卡',
    'no link at checkout': '结账时没有网络',
    'hold refused': '占用被拒绝',
    'order type changed': '订单类型已更改',
    'not used on the bill': '账单上没有使用',
  },
  export: {
    label: '导出',
    busy: '正在导出…',
    failed: '导出失败，没有保存任何文件。',
    fileName: (today) => `given-vouchers-${today}`,
    done: (count) => `已导出 ${count} 张优惠券`,
  },
};

const ms: GivenVouchersStrings = {
  title: 'Baucar diberi',
  summary: (shown, all) => `${shown} daripada ${all} baucar diberi`,
  loading: 'Memuatkan baucar yang diberi…',
  loadFailed: 'Baucar yang diberi tidak dapat dimuatkan.',
  retry: 'Cuba lagi',
  refresh: 'Muat semula',
  notAllowed: 'Hanya pemilik dan pengurus operasi melihat setiap baucar yang diberi. Untuk mencari baucar seorang ahli, guna Cari ahli di halaman Ahli.',
  search: 'Rujukan, nombor ahli atau telefon',
  phoneNotFound: 'Tiada ahli dengan telefon itu.',
  filters: {
    label: 'Penapis',
    clear: 'Kosongkan',
    done: (count) => `Tunjuk ${count}`,
    type: 'Jenis',
    status: 'Status',
    givenFrom: 'Diberi dari',
    givenUntil: 'Diberi hingga',
    all: 'Semua',
  },
  noneGiven: 'Belum ada baucar diberi.',
  noMatch: 'Tiada baucar diberi yang sepadan.',
  showMore: 'Tunjuk lagi',
  open: (reference) => `Buka baucar ${reference}`,
  noValue: '—',
  noEnd: 'Tiada had',
  erased: 'Dipadam',
  memberNumber: (memberNumber) => `#${memberNumber}`,
  columns: {
    type: 'Jenis',
    reference: 'Rujukan',
    member: 'Ahli',
    memberNumber: 'Nombor ahli',
    phone: 'Telefon',
    campaign: 'Kempen',
    how: 'Cara diberi',
    given: 'Diberi',
    validUntil: 'Sah hingga',
    status: 'Status',
    usedAt: 'Diguna di',
    usedOn: 'Diguna pada',
    receipt: 'Resit',
  },
  types: {
    'member voucher': 'Baucar ahli',
    'cash voucher card': 'Kad baucar tunai',
  },
  statuses: {
    usable: 'Boleh diguna',
    held: 'Dipegang di kiosk',
    used: 'Diguna',
    cancelled: 'Dibatalkan',
    expired: 'Tamat tempoh',
  },
  how: {
    joined: 'Semasa menyertai',
    entered: 'QR acara',
    drawn: 'Stesen baucar',
    card: 'Kad tuntutan',
    referral: 'Ganjaran jemputan',
    referred: 'Sertai melalui jemputan',
    audience: 'Dihantar ke segmen',
    game: 'Hadiah permainan',
    printed: 'Kad bercetak',
  },
  details: 'Butiran',
  history: 'Sejarah',
  steps: {
    issued: 'Diberi',
    viewed: 'Dilihat oleh ahli',
    revised: 'Beralih ke terma baharu tawarannya',
    printed: 'Dicetak',
    voided: 'Dibatalkan',
    held: (station, outlet) => `Dipegang oleh pesanan di ${station}, ${outlet}`,
    released: (station, reason) => `Dilepaskan di ${station}: ${reason}`,
    holdLapsed: (station) => `Pegangan di ${station} luput`,
    redeemed: (outlet) => `Diguna di ${outlet}`,
    redeemedAgain: (outlet) => `Diguna sekali lagi di ${outlet}`,
    receipt: (receipt, discount) => `Resit ${receipt}, potongan ${discount}`,
    revoked: (reason) => `Dibatalkan: ${reason}`,
    lapsed: 'Tamat tempoh tanpa diguna',
  },
  releaseReasons: {
    'started over': 'pesanan bermula semula',
    idle: 'kiosk melahu',
    'day closed': 'hari perniagaan ditutup',
    'payment not completed': 'bayaran tidak selesai',
    removed: 'dikeluarkan daripada pesanan',
    'e-voucher picked': 'baucar ahli dipilih',
    'card picked': 'kad baucar tunai dipilih',
    'no link at checkout': 'tiada internet semasa bayar',
    'hold refused': 'pegangan ditolak',
    'order type changed': 'jenis pesanan bertukar',
    'not used on the bill': 'tidak diguna pada bil',
  },
  export: {
    label: 'Eksport',
    busy: 'Mengeksport…',
    failed: 'Eksport gagal. Tiada apa disimpan.',
    fileName: (today) => `given-vouchers-${today}`,
    done: (count) => `${count} baucar dieksport`,
  },
};

export const t = byLocale({ en, zh, ms });
