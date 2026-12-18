import { byLocale } from '@makan/command-center/kit';
import type { RoundingMode } from '../domain/values.ts';
import type { DraftProblem, TierProblem } from './programme-draft.ts';

type Count = (value: number) => string;

interface MembershipStrings {
  readonly title: string;
  readonly editTitle: string;
  readonly reviewTitle: string;
  readonly version: (revision: number, at: string) => string;
  readonly versionName: (revision: number) => string;
  readonly notSetUp: string;
  readonly setUp: string;
  readonly edit: string;
  readonly loading: string;
  readonly loadFailed: string;
  readonly retry: string;
  readonly optional: string;
  readonly tiers: string;
  readonly rules: string;
  readonly history: string;
  readonly listed: (items: readonly string[]) => string;
  readonly both: (one: string, other: string) => string;
  readonly columns: Readonly<Record<'tier' | 'reach' | 'gives' | 'members' | 'version' | 'published' | 'tiers' | 'change' | 'before' | 'after', string>> & { readonly example: (amount: string) => string };
  readonly fromJoining: string;
  readonly givesNothing: string;
  readonly givesCashback: (percent: string) => string;
  readonly noRate: string;
  readonly rounding: string;
  readonly roundingHint: (amount: string) => string;
  readonly roundings: Readonly<Record<RoundingMode, string>>;
  readonly collectHours: string;
  readonly collectHoursHint: string;
  readonly hours: (hours: number) => string;
  readonly hoursInvalid: (max: number) => string;
  readonly capPerBill: string;
  readonly capPerBillField: (symbol: string) => string;
  readonly capPerBillHint: string;
  readonly noLimit: string;
  readonly amountInvalid: (symbol: string) => string;
  readonly firstTier: string;
  readonly addTier: string;
  readonly editTier: (name: string) => string;
  readonly nameEn: string;
  readonly nameMs: string;
  readonly nameZh: string;
  readonly badge: string;
  readonly badgeHint: string;
  readonly badgePick: string;
  readonly badgeChange: string;
  readonly badgeRemove: string;
  readonly badgeUploading: string;
  readonly badgeTooBig: string;
  readonly badgeWrongType: string;
  readonly badgeFailed: string;
  readonly reachField: (symbol: string) => string;
  readonly reachHint: (zero: string) => string;
  readonly rateField: string;
  readonly rateHint: string;
  readonly earns: (amount: string, cashback: string) => string;
  readonly earnsNothing: string;
  readonly saveTier: string;
  readonly tierProblem: Readonly<Record<TierProblem, (symbol: string) => string>>;
  readonly problem: Readonly<Record<DraftProblem, (zero: string, most: string) => string>>;
  readonly removeTitle: string;
  readonly removeLead: (members: number, count: Count) => string;
  readonly removeTo: string;
  readonly remove: string;
  readonly review: string;
  readonly renamed: (before: string, after: string) => string;
  readonly same: string;
  readonly status: Readonly<Record<'added' | 'changed' | 'removed', string>>;
  readonly notThere: string;
  readonly whatChanges: string;
  readonly kioskLabel: (amount: string) => string;
  readonly kioskSays: (amount: string) => string;
  readonly kioskMember: string;
  readonly kioskNone: string;
  readonly moves: (from: string, to: string) => string;
  readonly movesLabel: string;
  readonly movesNone: string;
  readonly members: (members: number, count: Count) => string;
  readonly publishLead: string;
  readonly publish: string;
  readonly publishing: string;
  readonly published: (revision: number) => string;
  readonly publishFailed: string;
  readonly revisionMoved: string;
  readonly startAgain: string;
  readonly leave: string;
}

const en: MembershipStrings = {
  title: 'Membership',
  editTitle: 'Edit membership',
  reviewTitle: 'Review and publish',
  version: (revision, at) => `Version ${String(revision)}, live since ${at}`,
  versionName: (revision) => `Version ${String(revision)}`,
  notSetUp: 'Membership is not published yet, so orders earn no cashback.',
  setUp: 'Set up membership',
  edit: 'Edit',
  loading: 'Loading',
  loadFailed: 'Could not load the membership.',
  retry: 'Try again',
  optional: 'optional',
  tiers: 'Tiers',
  rules: 'Rules',
  history: 'Versions',
  listed: (items) => items.join(', '),
  both: (one, other) => `${one}, ${other}`,
  columns: { tier: 'Tier', reach: 'Spend to reach', gives: 'Gives', members: 'Members now', version: 'Version', published: 'Published', tiers: 'Tiers', change: 'Change', before: 'Before', after: 'After', example: (amount) => `${amount} earns` },
  fromJoining: 'From joining',
  givesNothing: 'No cashback',
  givesCashback: (percent) => `${percent}% cashback`,
  noRate: 'none',
  rounding: 'Rounding',
  roundingHint: (amount) => `Cashback is in whole sen. The examples on this page are for a ${amount} bill.`,
  roundings: { up: 'Always up', 'half up': 'To the nearest sen', down: 'Always down' },
  collectHours: 'Time to collect',
  collectHoursHint: 'Hours after paying, from 1 to 168.',
  hours: (hours) => (hours === 1 ? '1 hour' : `${String(hours)} hours`),
  hoursInvalid: (max) => `Enter whole hours, from 1 to ${String(max)}.`,
  capPerBill: 'Most cashback for one bill',
  capPerBillField: (symbol) => `Most cashback for one bill (${symbol})`,
  capPerBillHint: 'Leave empty for no limit.',
  noLimit: 'No limit',
  amountInvalid: (symbol) => `Enter an amount in ${symbol}, like 10.`,
  firstTier: 'Member',
  addTier: 'Add tier',
  editTier: (name) => `Edit ${name}`,
  nameEn: 'Name',
  nameMs: 'Name in Malay',
  nameZh: 'Name in Chinese',
  badge: 'Badge',
  badgeHint: 'A PNG or WebP up to 512 KB.',
  badgePick: 'Add a badge',
  badgeChange: 'Change badge',
  badgeRemove: 'Remove',
  badgeUploading: 'Uploading',
  badgeTooBig: 'That picture is over 512 KB. Pick a smaller one.',
  badgeWrongType: 'Pick a PNG or WebP picture.',
  badgeFailed: 'The picture could not be saved. Try again.',
  reachField: (symbol) => `Spend to reach (${symbol})`,
  reachHint: (zero) => `The first tier is ${zero}, from joining. Tiers are listed in this order.`,
  rateField: 'Cashback (%)',
  rateHint: 'Like 0.5 or 1.5. Leave empty for no cashback.',
  earns: (amount, cashback) => `${amount} earns ${cashback}`,
  earnsNothing: 'This tier earns no cashback.',
  saveTier: 'Save tier',
  tierProblem: {
    'name needed': () => 'Give the tier a name.',
    'name too long': () => 'At most 20 characters.',
    'name taken': () => 'Another tier has this name.',
    'spend not an amount': (symbol) => `Enter an amount in ${symbol}, like 500.`,
    'spend taken': () => 'Another tier needs the same spend.',
    'rate not a percent': () => 'Enter a percent from 0 to 100 with at most two decimals, like 0.5.',
  },
  problem: {
    'no tier at 0': (zero) => `One tier must start at ${zero}.`,
    'rate falls': () => 'A higher tier must give at least as much cashback as the one below it.',
    'spend too high': (_zero, most) => `A tier's spend to reach can be at most ${most}. Lower it to publish.`,
  },
  removeTitle: 'Remove this tier',
  removeLead: (members, count) => (members === 0 ? 'No members are in this tier now.' : members === 1 ? '1 member is in this tier now.' : `${count(members)} members are in this tier now.`),
  removeTo: 'Its members go to',
  remove: 'Remove tier',
  review: 'Review',
  renamed: (before, after) => `${before}, now ${after}`,
  same: 'No change',
  status: { added: 'Added', changed: 'Changed', removed: 'Removed' },
  notThere: '-',
  whatChanges: 'When you publish',
  kioskLabel: (amount) => `The kiosk on a ${amount} bill`,
  kioskSays: (amount) => `Earn ${amount} cashback on this order`,
  kioskMember: 'Scan to collect your member rewards',
  kioskNone: 'No cashback QR',
  moves: (from, to) => `From ${from} to ${to}`,
  movesLabel: 'Members who move',
  movesNone: 'None',
  members: (members, count) => (members === 1 ? '1 member' : `${count(members)} members`),
  publishLead: 'It takes effect at once. Bills already paid keep the cashback they showed.',
  publish: 'Publish',
  publishing: 'Publishing',
  published: (revision) => `Version ${String(revision)} is live.`,
  publishFailed: 'Could not publish. Try again.',
  revisionMoved: 'Someone published another version while you were editing. Start again from it.',
  startAgain: 'Start again',
  leave: 'Leave without publishing? Your changes will be lost.',
};

const zh: MembershipStrings = {
  title: '会员计划',
  editTitle: '编辑会员计划',
  reviewTitle: '检查并发布',
  version: (revision, at) => `第 ${String(revision)} 版，自 ${at} 起生效`,
  versionName: (revision) => `第 ${String(revision)} 版`,
  notSetUp: '会员计划尚未发布，订单暂不赚取现金回馈。',
  setUp: '设置会员计划',
  edit: '编辑',
  loading: '加载中',
  loadFailed: '无法加载会员计划。',
  retry: '重试',
  optional: '选填',
  tiers: '等级',
  rules: '规则',
  history: '版本',
  listed: (items) => items.join('、'),
  both: (one, other) => `${one}，${other}`,
  columns: { tier: '等级', reach: '所需消费', gives: '奖励', members: '现有会员', version: '版本', published: '发布时间', tiers: '等级', change: '变更', before: '之前', after: '之后', example: (amount) => `消费 ${amount} 可得` },
  fromJoining: '加入即享',
  givesNothing: '无现金回馈',
  givesCashback: (percent) => `${percent}% 现金回馈`,
  noRate: '无',
  rounding: '进位方式',
  roundingHint: (amount) => `现金回馈以整仙计算。本页示例以 ${amount} 账单计算。`,
  roundings: { up: '一律进位', 'half up': '四舍五入', down: '一律舍去' },
  collectHours: '领取时限',
  collectHoursHint: '付款后的小时数，1 至 168。',
  hours: (hours) => `${String(hours)} 小时`,
  hoursInvalid: (max) => `请输入 1 至 ${String(max)} 的整数小时。`,
  capPerBill: '每张账单最高现金回馈',
  capPerBillField: (symbol) => `每张账单最高现金回馈（${symbol}）`,
  capPerBillHint: '留空表示不设上限。',
  noLimit: '不设上限',
  amountInvalid: (symbol) => `请输入 ${symbol} 金额，例如 10。`,
  firstTier: '会员',
  addTier: '添加等级',
  editTier: (name) => `编辑 ${name}`,
  nameEn: '名称',
  nameMs: '马来文名称',
  nameZh: '中文名称',
  badge: '徽章',
  badgeHint: 'PNG 或 WebP 图片，不超过 512 KB。',
  badgePick: '添加徽章',
  badgeChange: '更换徽章',
  badgeRemove: '移除',
  badgeUploading: '上传中',
  badgeTooBig: '图片超过 512 KB，请选择较小的图片。',
  badgeWrongType: '请选择 PNG 或 WebP 图片。',
  badgeFailed: '图片未能保存，请重试。',
  reachField: (symbol) => `所需消费（${symbol}）`,
  reachHint: (zero) => `第一个等级为 ${zero}，加入即享。等级按此顺序排列。`,
  rateField: '现金回馈（%）',
  rateHint: '例如 0.5 或 1.5。留空表示没有现金回馈。',
  earns: (amount, cashback) => `消费 ${amount} 可得 ${cashback}`,
  earnsNothing: '此等级没有现金回馈。',
  saveTier: '保存等级',
  tierProblem: {
    'name needed': () => '请输入等级名称。',
    'name too long': () => '最多 20 个字符。',
    'name taken': () => '已有等级使用此名称。',
    'spend not an amount': (symbol) => `请输入 ${symbol} 金额，例如 500。`,
    'spend taken': () => '已有等级使用相同的消费金额。',
    'rate not a percent': () => '请输入 0 至 100 的百分比，最多两位小数，例如 0.5。',
  },
  problem: {
    'no tier at 0': (zero) => `必须有一个等级从 ${zero} 开始。`,
    'rate falls': () => '较高等级的现金回馈不可低于较低等级。',
    'spend too high': (_zero, most) => `等级所需消费最高为 ${most}，请调低后再发布。`,
  },
  removeTitle: '移除此等级',
  removeLead: (members, count) => (members === 0 ? '此等级目前没有会员。' : `此等级目前有 ${count(members)} 位会员。`),
  removeTo: '会员转入',
  remove: '移除等级',
  review: '检查',
  renamed: (before, after) => `${before}，改为 ${after}`,
  same: '无变更',
  status: { added: '新增', changed: '已更改', removed: '已移除' },
  notThere: '-',
  whatChanges: '发布之后',
  kioskLabel: (amount) => `${amount} 账单在自助点餐机显示`,
  kioskSays: (amount) => `本单可赚取 ${amount} 现金回馈`,
  kioskMember: '扫码领取您的会员奖励',
  kioskNone: '不显示现金回馈二维码',
  moves: (from, to) => `由 ${from} 转至 ${to}`,
  movesLabel: '等级变动的会员',
  movesNone: '无',
  members: (members, count) => `${count(members)} 位会员`,
  publishLead: '发布后立即生效。已付款的账单保留原先显示的现金回馈。',
  publish: '发布',
  publishing: '发布中',
  published: (revision) => `第 ${String(revision)} 版已生效。`,
  publishFailed: '发布失败，请重试。',
  revisionMoved: '您编辑期间，有人发布了另一个版本。请从该版本重新开始。',
  startAgain: '重新开始',
  leave: '未发布就离开？您的更改将不会保留。',
};

const ms: MembershipStrings = {
  title: 'Keahlian',
  editTitle: 'Sunting keahlian',
  reviewTitle: 'Semak dan terbitkan',
  version: (revision, at) => `Versi ${String(revision)}, berkuat kuasa sejak ${at}`,
  versionName: (revision) => `Versi ${String(revision)}`,
  notSetUp: 'Keahlian belum diterbitkan, jadi pesanan tidak memperoleh pulangan tunai.',
  setUp: 'Sediakan keahlian',
  edit: 'Sunting',
  loading: 'Memuatkan',
  loadFailed: 'Keahlian tidak dapat dimuatkan.',
  retry: 'Cuba lagi',
  optional: 'pilihan',
  tiers: 'Tahap',
  rules: 'Peraturan',
  history: 'Versi',
  listed: (items) => items.join(', '),
  both: (one, other) => `${one}, ${other}`,
  columns: { tier: 'Tahap', reach: 'Perbelanjaan diperlukan', gives: 'Ganjaran', members: 'Ahli sekarang', version: 'Versi', published: 'Diterbitkan', tiers: 'Tahap', change: 'Perubahan', before: 'Sebelum', after: 'Selepas', example: (amount) => `${amount} memperoleh` },
  fromJoining: 'Sejak menyertai',
  givesNothing: 'Tiada pulangan tunai',
  givesCashback: (percent) => `Pulangan tunai ${percent}%`,
  noRate: 'tiada',
  rounding: 'Pembundaran',
  roundingHint: (amount) => `Pulangan tunai dalam sen penuh. Contoh di halaman ini adalah untuk bil ${amount}.`,
  roundings: { up: 'Sentiasa ke atas', 'half up': 'Kepada sen terdekat', down: 'Sentiasa ke bawah' },
  collectHours: 'Masa untuk mengumpul',
  collectHoursHint: 'Jam selepas membayar, dari 1 hingga 168.',
  hours: (hours) => `${String(hours)} jam`,
  hoursInvalid: (max) => `Masukkan jam penuh, dari 1 hingga ${String(max)}.`,
  capPerBill: 'Pulangan tunai maksimum bagi satu bil',
  capPerBillField: (symbol) => `Pulangan tunai maksimum bagi satu bil (${symbol})`,
  capPerBillHint: 'Biarkan kosong jika tiada had.',
  noLimit: 'Tiada had',
  amountInvalid: (symbol) => `Masukkan jumlah dalam ${symbol}, seperti 10.`,
  firstTier: 'Ahli',
  addTier: 'Tambah tahap',
  editTier: (name) => `Sunting ${name}`,
  nameEn: 'Nama',
  nameMs: 'Nama dalam bahasa Melayu',
  nameZh: 'Nama dalam bahasa Cina',
  badge: 'Lencana',
  badgeHint: 'PNG atau WebP sehingga 512 KB.',
  badgePick: 'Tambah lencana',
  badgeChange: 'Tukar lencana',
  badgeRemove: 'Buang',
  badgeUploading: 'Memuat naik',
  badgeTooBig: 'Gambar itu melebihi 512 KB. Pilih yang lebih kecil.',
  badgeWrongType: 'Pilih gambar PNG atau WebP.',
  badgeFailed: 'Gambar tidak dapat disimpan. Cuba lagi.',
  reachField: (symbol) => `Perbelanjaan diperlukan (${symbol})`,
  reachHint: (zero) => `Tahap pertama ialah ${zero}, sejak menyertai. Tahap disenaraikan mengikut susunan ini.`,
  rateField: 'Pulangan tunai (%)',
  rateHint: 'Seperti 0.5 atau 1.5. Biarkan kosong jika tiada pulangan tunai.',
  earns: (amount, cashback) => `${amount} memperoleh ${cashback}`,
  earnsNothing: 'Tahap ini tidak memperoleh pulangan tunai.',
  saveTier: 'Simpan tahap',
  tierProblem: {
    'name needed': () => 'Berikan nama kepada tahap ini.',
    'name too long': () => 'Paling banyak 20 aksara.',
    'name taken': () => 'Tahap lain menggunakan nama ini.',
    'spend not an amount': (symbol) => `Masukkan jumlah dalam ${symbol}, seperti 500.`,
    'spend taken': () => 'Tahap lain memerlukan perbelanjaan yang sama.',
    'rate not a percent': () => 'Masukkan peratus dari 0 hingga 100 dengan paling banyak dua tempat perpuluhan, seperti 0.5.',
  },
  problem: {
    'no tier at 0': (zero) => `Satu tahap mesti bermula pada ${zero}.`,
    'rate falls': () => 'Tahap yang lebih tinggi mesti memberi pulangan tunai sekurang-kurangnya sama dengan tahap di bawahnya.',
    'spend too high': (_zero, most) => `Perbelanjaan diperlukan bagi satu tahap paling tinggi ${most}. Kurangkan untuk menerbitkannya.`,
  },
  removeTitle: 'Buang tahap ini',
  removeLead: (members, count) => (members === 0 ? 'Tiada ahli dalam tahap ini sekarang.' : `${count(members)} ahli dalam tahap ini sekarang.`),
  removeTo: 'Ahlinya berpindah ke',
  remove: 'Buang tahap',
  review: 'Semak',
  renamed: (before, after) => `${before}, kini ${after}`,
  same: 'Tiada perubahan',
  status: { added: 'Ditambah', changed: 'Diubah', removed: 'Dibuang' },
  notThere: '-',
  whatChanges: 'Apabila anda terbitkan',
  kioskLabel: (amount) => `Kiosk bagi bil ${amount}`,
  kioskSays: (amount) => `Dapatkan pulangan tunai ${amount} untuk pesanan ini`,
  kioskMember: 'Imbas untuk mengumpul ganjaran ahli anda',
  kioskNone: 'Tiada QR pulangan tunai',
  moves: (from, to) => `Dari ${from} ke ${to}`,
  movesLabel: 'Ahli yang berpindah',
  movesNone: 'Tiada',
  members: (members, count) => `${count(members)} ahli`,
  publishLead: 'Ia berkuat kuasa serta-merta. Bil yang telah dibayar mengekalkan pulangan tunai yang dipaparkan.',
  publish: 'Terbitkan',
  publishing: 'Menerbitkan',
  published: (revision) => `Versi ${String(revision)} sedang berkuat kuasa.`,
  publishFailed: 'Tidak dapat diterbitkan. Cuba lagi.',
  revisionMoved: 'Versi lain telah diterbitkan semasa anda menyunting. Mulakan semula daripadanya.',
  startAgain: 'Mula semula',
  leave: 'Keluar tanpa menerbitkan? Perubahan anda akan hilang.',
};

export const t = byLocale({ en, zh, ms });
