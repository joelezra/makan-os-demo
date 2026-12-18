import { byLocale, type Locale } from '@makan/command-center/kit';
import type { DINING_MODES, OFFER_COMBINING } from '../domain/values.ts';

type DiningMode = (typeof DINING_MODES)[number];
type Rule = (typeof OFFER_COMBINING)[number];
/** Money as the market writes it (the kit's MarketFormat `money`). */
type Money = (sen: number) => string;

/** The words of the automatic offers on the Vouchers page (design 3.13: the catalogue editor's "Give automatically") and of the combining rule. */
export interface AutomaticStrings {
  readonly title: string;
  readonly lead: string;
  readonly add: string;
  readonly none: string;
  readonly allStopped: string;
  readonly showStopped: (count: string) => string;
  readonly newTitle: string;
  readonly editTitle: string;
  readonly editLead: (revision: number) => string;
  readonly columns: { readonly offer: string; readonly uses: string; readonly status: string };
  readonly uses: (uses: string, sen: string) => string;
  readonly edit: (name: string) => string;
  readonly nameHint: string;
  readonly outlets: string;
  readonly modes: string;
  readonly everyHint: string;
  readonly mode: Readonly<Record<DiningMode, string>>;
  readonly days: string;
  readonly hoursFrom: string;
  readonly hoursUntil: string;
  readonly audience: string;
  readonly audiences: Readonly<Record<'anyone' | 'members', string>>;
  readonly reward: string;
  readonly rewards: Readonly<Record<'flat' | 'group steps', string>>;
  readonly item: string;
  readonly itemPick: string;
  readonly noItems: string;
  /** A free item the offer holds that is no longer on the menu. */
  readonly offMenu: (name: string) => string;
  readonly stepTitle: (n: number) => string;
  readonly stepFrom: string;
  readonly addStep: string;
  readonly removeStep: string;
  readonly usesPerMember: string;
  readonly priority: string;
  readonly priorityHint: string;
  readonly stackable: string;
  readonly stackableHint: string;
  readonly validFrom: string;
  readonly validUntil: string;
  readonly control: string;
  readonly controls: Readonly<Record<'none' | 'members' | 'days', string>>;
  readonly controlHint: Readonly<Record<'members' | 'days', string>>;
  readonly controlPercent: string;
  /** The one-line preview: "Applies to: pickup at TRX, weekdays 11:00–14:00, anyone". */
  readonly applies: (parts: readonly string[]) => string;
  readonly everyOutlet: string;
  readonly at: (outlets: readonly string[]) => string;
  readonly anyMode: string;
  readonly anyTime: string;
  readonly fromSpend: (amount: string) => string;
  /** A segment audience in the one-line preview: the members a segment matches. */
  readonly inSegment: (segment: string) => string;
  readonly step: (diners: number, reward: string) => string;
  readonly freeItem: (item: string) => string;
  readonly save: string;
  readonly saving: string;
  readonly failed: string;
  /** A save the business refused for a free item, outlet or segment it no longer holds. */
  readonly refused: Readonly<Record<'unknown item' | 'unknown outlet' | 'unknown segment', string>>;
  readonly archive: string;
  readonly active: string;
  readonly archived: string;
  readonly invalid: {
    readonly name: string;
    readonly item: string;
    readonly offMenu: string;
    readonly steps: string;
    readonly whole: string;
    readonly percent: string;
    readonly hours: string;
    readonly until: string;
  };
  readonly rule: {
    readonly title: string;
    readonly lead: string;
    readonly choose: string;
    readonly choice: Readonly<Record<Rule, string>>;
    /** A worked line on a sample bill with two offers, 10% and 5%. */
    readonly worked: Readonly<Record<Rule, (money: Money) => string>>;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly failed: string;
  };
}

const en: AutomaticStrings = {
  title: 'Automatic offers',
  lead: 'Given with no voucher to every order that meets their conditions.',
  add: 'Give automatically',
  none: 'No automatic offer yet. Nothing is given automatically until you add one.',
  allStopped: 'Every automatic offer is stopped: nothing is given automatically.',
  showStopped: (count) => `Show stopped (${count})`,
  newTitle: 'Give automatically',
  editTitle: 'Edit automatic offer',
  editLead: (revision) => `Saving makes revision ${String(revision + 1)}. Orders already decided keep what they got.`,
  columns: { offer: 'Automatic offer', uses: 'Used', status: 'Status' },
  uses: (uses, sen) => `${uses} · ${sen} off`,
  edit: (name) => `Edit ${name}`,
  nameHint: 'Diners see it on the order, like Lunch pickup 12%.',
  outlets: 'Outlets',
  modes: 'Ways of ordering',
  everyHint: 'None ticked: every one.',
  mode: { 'dine in': 'Dine in', takeaway: 'Takeaway', pickup: 'Pickup', delivery: 'Delivery' },
  days: 'Days',
  hoursFrom: 'From (time)',
  hoursUntil: 'Until (time)',
  audience: 'For',
  audiences: { anyone: 'Anyone', members: 'Members only' },
  reward: 'Reward',
  rewards: { flat: 'One reward', 'group steps': 'By group size' },
  item: 'Free item',
  itemPick: 'Pick a menu item',
  noItems: 'The menu has no items yet.',
  offMenu: (name) => `${name} (off the menu)`,
  stepTitle: (n) => `Step ${String(n)}`,
  stepFrom: 'From diners',
  addStep: 'Add a step',
  removeStep: 'Remove',
  usesPerMember: 'Times one member may get it',
  priority: 'Priority',
  priorityHint: '0 to 1000. Higher wins a tie and takes a place first when at most four discounts fit. Free items always come off first; after them, higher applies first, except that under best single offer the best one applies before the other discounts.',
  stackable: 'Applies on top of the best offer',
  stackableHint: 'While offers combine as the best single offer, this one still applies too: after the best one, or first if it is a free item.',
  validFrom: 'First day',
  validUntil: 'Last day',
  control: 'Hold back to measure it',
  controls: { none: 'No', members: 'Some members', days: 'Some days' },
  controlHint: { members: 'The same members never get it, so its effect can be measured.', days: 'On some whole days at each outlet it is not given at all, so its effect can be measured.' },
  controlPercent: 'Held back (%)',
  applies: (parts) => `Applies to: ${parts.join(', ')}`,
  everyOutlet: 'at every outlet',
  at: (outlets) => `at ${outlets.join(', ')}`,
  anyMode: 'every way of ordering',
  anyTime: 'any time',
  fromSpend: (amount) => `spending ${amount} or more`,
  inSegment: (segment) => `members in ${segment}`,
  step: (diners, reward) => `${String(diners)} diners: ${reward}`,
  freeItem: (item) => `${item} free`,
  save: 'Save',
  saving: 'Saving',
  failed: 'Could not save the offer. Try again.',
  refused: {
    'unknown item': 'The free item is off the menu. Pick another item.',
    'unknown outlet': 'An outlet the offer names is no longer in the business. Pick the outlets again.',
    'unknown segment': 'The segment the offer is for no longer exists. Stop this offer and add a new one.',
  },
  archive: 'Stop giving it',
  active: 'Given',
  archived: 'Stopped',
  invalid: {
    name: 'Give the offer a name.',
    item: 'Pick the free item.',
    offMenu: 'This item is off the menu. Pick another item.',
    steps: 'Each step needs 2 to 30 diners, more than the step before.',
    whole: 'Enter a whole number.',
    percent: 'Enter 1 to 50.',
    hours: 'Give both times, the second after the first.',
    until: 'The last day is on or after the first.',
  },
  rule: {
    title: 'When several apply',
    lead: 'How automatic offers that all apply to one bill combine, for the whole business.',
    choose: 'How they combine',
    choice: { 'best single': 'Best single offer', added: 'Added', compounded: 'Compounded' },
    worked: {
      'best single': (money) => `A ${money(5000)} bill with 10% and 5%: ${money(500)} off, the best one. The diner gets whichever single offer saves the most, plus any stackable offers.`,
      added: (money) => `A ${money(5000)} bill with 10% and 5%: 15%, ${money(750)} off.`,
      compounded: (money) => `A ${money(5000)} bill with 10% and 5%: ${money(500)}, then 5% of the rest, ${money(725)} off.`,
    },
    save: 'Save',
    saving: 'Saving',
    saved: 'Saved. Orders decided from now on combine this way.',
    failed: 'Could not save. Try again.',
  },
};

const zh: AutomaticStrings = {
  title: '自动优惠',
  lead: '无需优惠券，符合条件的订单都会获得。',
  add: '自动给予',
  none: '还没有自动优惠。添加之前不会自动给予任何优惠。',
  allStopped: '所有自动优惠都已停止，不会自动给予任何优惠。',
  showStopped: (count) => `显示已停止 (${count})`,
  newTitle: '自动给予',
  editTitle: '编辑自动优惠',
  editLead: (revision) => `保存后成为第 ${String(revision + 1)} 版。已决定的订单保持原样。`,
  columns: { offer: '自动优惠', uses: '已使用', status: '状态' },
  uses: (uses, sen) => `${uses} · 减 ${sen}`,
  edit: (name) => `编辑${name}`,
  nameHint: '顾客会在订单上看到，例如：午餐自取 12%。',
  outlets: '门店',
  modes: '点餐方式',
  everyHint: '不勾选：全部适用。',
  mode: { 'dine in': '堂食', takeaway: '外带', pickup: '自取', delivery: '外送' },
  days: '日子',
  hoursFrom: '开始时间',
  hoursUntil: '结束时间',
  audience: '对象',
  audiences: { anyone: '所有人', members: '仅限会员' },
  reward: '奖励',
  rewards: { flat: '单一奖励', 'group steps': '按人数' },
  item: '免费品项',
  itemPick: '选择菜单品项',
  noItems: '菜单还没有品项。',
  offMenu: (name) => `${name}（已下架）`,
  stepTitle: (n) => `第 ${String(n)} 级`,
  stepFrom: '起始人数',
  addStep: '添加一级',
  removeStep: '移除',
  usesPerMember: '每位会员可获得次数',
  priority: '优先级',
  priorityHint: '0 至 1000。数字越高，平手时优先，最多四个优惠时也先占位。免费品项总是最先扣除；之后数字越高越先计算，但采用最佳单一优惠时，最佳的那个先于其他折扣计算。',
  stackable: '可叠加在最佳优惠之上',
  stackableHint: '规则为“最佳单一优惠”时，此优惠仍然适用：在最佳优惠之后计算；若是免费品项则最先扣除。',
  validFrom: '首日',
  validUntil: '最后一日',
  control: '保留对照组以衡量效果',
  controls: { none: '不保留', members: '部分会员', days: '部分日子' },
  controlHint: { members: '同一批会员永远不会获得，以便衡量效果。', days: '每家门店有些整天完全不给予，以便衡量效果。' },
  controlPercent: '保留比例 (%)',
  applies: (parts) => `适用：${parts.join('，')}`,
  everyOutlet: '所有门店',
  at: (outlets) => `限 ${outlets.join('、')}`,
  anyMode: '所有点餐方式',
  anyTime: '任何时间',
  fromSpend: (amount) => `消费满 ${amount}`,
  inSegment: (segment) => `${segment}的会员`,
  step: (diners, reward) => `${String(diners)} 人：${reward}`,
  freeItem: (item) => `免费 ${item}`,
  save: '保存',
  saving: '保存中',
  failed: '无法保存优惠，请重试。',
  refused: {
    'unknown item': '免费品项已下架，请另选品项。',
    'unknown outlet': '优惠所列的某个分店已不在本公司，请重新选择分店。',
    'unknown segment': '优惠所针对的分群已不存在，请停止此优惠并新增一个。',
  },
  archive: '停止给予',
  active: '给予中',
  archived: '已停止',
  invalid: {
    name: '请为优惠命名。',
    item: '请选择免费品项。',
    offMenu: '此品项已下架，请另选品项。',
    steps: '每一级需 2 至 30 人，且多于上一级。',
    whole: '请输入整数。',
    percent: '请输入 1 至 50。',
    hours: '请填写两个时间，第二个晚于第一个。',
    until: '最后一日须在首日当天或之后。',
  },
  rule: {
    title: '多个优惠同时适用时',
    lead: '同一张账单适用多个自动优惠时如何合并，全公司统一。',
    choose: '合并方式',
    choice: { 'best single': '最佳单一优惠', added: '相加', compounded: '逐个计算' },
    worked: {
      'best single': (money) => `${money(5000)} 的账单，10% 与 5%：减 ${money(500)}，取最佳。顾客获得最省钱的一个优惠，再加上所有可叠加的优惠。`,
      added: (money) => `${money(5000)} 的账单，10% 与 5%：15%，减 ${money(750)}。`,
      compounded: (money) => `${money(5000)} 的账单，10% 与 5%：先减 ${money(500)}，余额再减 5%，共减 ${money(725)}。`,
    },
    save: '保存',
    saving: '保存中',
    saved: '已保存。今后决定的订单按此合并。',
    failed: '无法保存，请重试。',
  },
};

const ms: AutomaticStrings = {
  title: 'Tawaran automatik',
  lead: 'Diberi tanpa baucar kepada setiap pesanan yang memenuhi syaratnya.',
  add: 'Beri secara automatik',
  none: 'Belum ada tawaran automatik. Tiada apa diberi secara automatik sehingga anda menambahnya.',
  allStopped: 'Semua tawaran automatik dihentikan: tiada apa diberi secara automatik.',
  showStopped: (count) => `Tunjuk yang dihentikan (${count})`,
  newTitle: 'Beri secara automatik',
  editTitle: 'Sunting tawaran automatik',
  editLead: (revision) => `Simpan menjadikannya semakan ${String(revision + 1)}. Pesanan yang sudah diputuskan kekal.`,
  columns: { offer: 'Tawaran automatik', uses: 'Digunakan', status: 'Status' },
  uses: (uses, sen) => `${uses} · potongan ${sen}`,
  edit: (name) => `Sunting ${name}`,
  nameHint: 'Pelanggan melihatnya pada pesanan, seperti Ambil sendiri tengah hari 12%.',
  outlets: 'Cawangan',
  modes: 'Cara memesan',
  everyHint: 'Tiada ditanda: semua.',
  mode: { 'dine in': 'Makan di sini', takeaway: 'Bungkus', pickup: 'Ambil sendiri', delivery: 'Penghantaran' },
  days: 'Hari',
  hoursFrom: 'Dari (masa)',
  hoursUntil: 'Hingga (masa)',
  audience: 'Untuk',
  audiences: { anyone: 'Sesiapa', members: 'Ahli sahaja' },
  reward: 'Ganjaran',
  rewards: { flat: 'Satu ganjaran', 'group steps': 'Ikut saiz kumpulan' },
  item: 'Item percuma',
  itemPick: 'Pilih item menu',
  noItems: 'Menu belum ada item.',
  offMenu: (name) => `${name} (tiada dalam menu)`,
  stepTitle: (n) => `Tahap ${String(n)}`,
  stepFrom: 'Dari bilangan pelanggan',
  addStep: 'Tambah satu tahap',
  removeStep: 'Buang',
  usesPerMember: 'Kali seorang ahli boleh mendapatnya',
  priority: 'Keutamaan',
  priorityHint: '0 hingga 1000. Lebih tinggi menang jika seri dan diberi tempat dahulu apabila hanya empat potongan muat. Item percuma sentiasa ditolak dahulu; selepas itu yang lebih tinggi dikira dahulu, kecuali dengan satu tawaran terbaik, yang terbaik dikira sebelum potongan lain.',
  stackable: 'Terpakai di atas tawaran terbaik',
  stackableHint: 'Semasa tawaran digabung sebagai satu tawaran terbaik, yang ini tetap terpakai: selepas yang terbaik, atau dahulu jika ia item percuma.',
  validFrom: 'Hari pertama',
  validUntil: 'Hari terakhir',
  control: 'Tahan untuk mengukurnya',
  controls: { none: 'Tidak', members: 'Sebahagian ahli', days: 'Sebahagian hari' },
  controlHint: { members: 'Ahli yang sama tidak pernah mendapatnya, supaya kesannya dapat diukur.', days: 'Pada beberapa hari penuh di setiap cawangan ia tidak diberi langsung, supaya kesannya dapat diukur.' },
  controlPercent: 'Ditahan (%)',
  applies: (parts) => `Terpakai untuk: ${parts.join(', ')}`,
  everyOutlet: 'di semua cawangan',
  at: (outlets) => `di ${outlets.join(', ')}`,
  anyMode: 'semua cara memesan',
  anyTime: 'bila-bila masa',
  fromSpend: (amount) => `berbelanja ${amount} atau lebih`,
  inSegment: (segment) => `ahli dalam ${segment}`,
  step: (diners, reward) => `${String(diners)} pelanggan: ${reward}`,
  freeItem: (item) => `${item} percuma`,
  save: 'Simpan',
  saving: 'Menyimpan',
  failed: 'Tawaran tidak dapat disimpan. Cuba lagi.',
  refused: {
    'unknown item': 'Item percuma itu tiada lagi dalam menu. Pilih item lain.',
    'unknown outlet': 'Satu cawangan yang dinamakan tawaran ini tiada lagi dalam perniagaan. Pilih cawangan semula.',
    'unknown segment': 'Segmen tawaran ini tiada lagi. Hentikan tawaran ini dan tambah yang baharu.',
  },
  archive: 'Berhenti memberi',
  active: 'Diberi',
  archived: 'Dihentikan',
  invalid: {
    name: 'Beri tawaran itu nama.',
    item: 'Pilih item percuma.',
    offMenu: 'Item ini tiada dalam menu. Pilih item lain.',
    steps: 'Setiap tahap perlu 2 hingga 30 pelanggan, lebih daripada tahap sebelumnya.',
    whole: 'Masukkan nombor bulat.',
    percent: 'Masukkan 1 hingga 50.',
    hours: 'Beri kedua-dua masa, yang kedua selepas yang pertama.',
    until: 'Hari terakhir pada atau selepas hari pertama.',
  },
  rule: {
    title: 'Apabila beberapa terpakai',
    lead: 'Cara tawaran automatik yang semuanya terpakai pada satu bil digabungkan, untuk seluruh perniagaan.',
    choose: 'Cara digabungkan',
    choice: { 'best single': 'Satu tawaran terbaik', added: 'Dijumlahkan', compounded: 'Berturutan' },
    worked: {
      'best single': (money) => `Bil ${money(5000)} dengan 10% dan 5%: potongan ${money(500)}, yang terbaik. Pelanggan mendapat satu tawaran yang paling jimat, ditambah semua tawaran yang boleh digabung.`,
      added: (money) => `Bil ${money(5000)} dengan 10% dan 5%: 15%, potongan ${money(750)}.`,
      compounded: (money) => `Bil ${money(5000)} dengan 10% dan 5%: ${money(500)}, kemudian 5% daripada bakinya, potongan ${money(725)}.`,
    },
    save: 'Simpan',
    saving: 'Menyimpan',
    saved: 'Disimpan. Pesanan yang diputuskan mulai sekarang digabung begini.',
    failed: 'Tidak dapat disimpan. Cuba lagi.',
  },
};

const AUTOMATIC_STRINGS: Readonly<Record<Locale, AutomaticStrings>> = { en, zh, ms };

export const ta: AutomaticStrings = byLocale(AUTOMATIC_STRINGS);
