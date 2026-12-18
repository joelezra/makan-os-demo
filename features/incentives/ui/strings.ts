import { byLocale } from '@makan/command-center/kit';
import type { Measure, MonthState } from '../domain/values.ts';

/** Every word the incentive pages show, one object per locale of the same type. */
export interface IncentivesStrings {
  readonly common: { readonly loadFailed: string; readonly failed: string; readonly saving: string; readonly unnamed: string; readonly noOutlets: string };
  readonly measures: Readonly<Record<Measure, string>>;
  readonly wallet: { readonly label: string; readonly thisMonth: string; readonly lastShift: string; readonly met: (amount: string) => string; readonly notMet: (ratePercent: number | null) => string };
  readonly rules: {
    readonly title: string;
    readonly lead: string;
    readonly rule: string;
    readonly name: string;
    readonly measure: string;
    readonly target: string;
    readonly targetHint: (min: number, max: number) => string;
    readonly amount: string;
    readonly amountHint: (max: string) => string;
    readonly outlets: string;
    readonly everyOutlet: string;
    readonly remove: string;
    readonly add: string;
    readonly cap: string;
    readonly capHint: (max: string) => string;
    readonly stars: string;
    readonly starsHint: (min: number, max: number) => string;
    readonly signOff: string;
    readonly signOffHint: string;
    readonly save: string;
    readonly saved: string;
    readonly inForce: (from: string) => string;
    readonly nameMissing: string;
    readonly namedTwice: string;
    readonly targetInvalid: string;
    readonly amountInvalid: string;
    readonly capInvalid: string;
    readonly starsInvalid: string;
  };
  readonly reviews: {
    readonly title: string;
    readonly lead: string;
    readonly outlet: string;
    readonly day: string;
    readonly stars: string;
    readonly record: string;
    readonly recorded: string;
    readonly notTraded: string;
    readonly dayMissing: string;
    readonly recent: string;
    readonly none: string;
    readonly by: string;
  };
  readonly months: {
    readonly title: string;
    readonly lead: string;
    readonly month: string;
    readonly states: Readonly<Record<MonthState, string>>;
    readonly crewMember: string;
    readonly earned: string;
    readonly total: string;
    readonly close: string;
    readonly closing: string;
    readonly closed: string;
    readonly notOver: string;
    readonly signOff: string;
    readonly signedOff: string;
    readonly none: string;
    readonly open: string;
  };
}

const en: IncentivesStrings = {
  common: { loadFailed: 'Could not load the incentives.', failed: 'That did not go through. Try again.', saving: 'Saving…', unnamed: 'Unnamed', noOutlets: 'The group has no outlets yet.' },
  measures: { 'department on time': "Their department's orders on time during the shift", 'outlet on time': "The outlet's orders on time that day", 'no bad review': 'No bad Google review that day' },
  wallet: { label: 'Incentives', thisMonth: 'Earned this month', lastShift: 'Last shift', met: (amount) => `Met, +${amount}`, notMet: (rate) => (rate === null ? 'Not met' : `Not met (${String(rate)}% on time)`) },
  rules: {
    title: 'Incentive rules',
    lead: 'What each crew member earns for a shift and for the team. A change applies from the next business day; a past shift keeps its result.',
    rule: 'Rule',
    name: 'Name',
    measure: 'Measure',
    target: 'Target on time (%)',
    targetHint: (min, max) => `A whole number from ${String(min)} to ${String(max)}.`,
    amount: 'Earns (RM)',
    amountHint: (max) => `Up to ${max} each time it is met.`,
    outlets: 'Outlets',
    everyOutlet: 'Every outlet',
    remove: 'Remove',
    add: 'Add a rule',
    cap: 'Monthly cap per crew member (RM)',
    capHint: (max) => `Up to ${max}. Nothing more is earned that month once a wallet reaches it.`,
    stars: 'A review is bad below (stars)',
    starsHint: (min, max) => `From ${String(min)} to ${String(max)}.`,
    signOff: 'Totals wait for a manager to sign off before payroll',
    signOffHint: 'Off: a month is final as soon as it closes.',
    save: 'Save rules',
    saved: 'Saved. The rules apply from the next business day.',
    inForce: (from) => `These rules apply from ${from}.`,
    nameMissing: 'Name every rule.',
    namedTwice: 'Two rules have the same name.',
    targetInvalid: 'Enter a target from 1 to 100.',
    amountInvalid: 'Enter an amount in ringgit and sen within the limit.',
    capInvalid: 'Enter a cap in ringgit and sen within the limit.',
    starsInvalid: 'Choose the stars from the list.',
  },
  reviews: {
    title: 'Google reviews',
    lead: "Enter each Google review's stars for the day it was left. The team's review rule is met on a day with no bad review.",
    outlet: 'Outlet',
    day: 'Day',
    stars: 'Stars',
    record: 'Record review',
    recorded: 'Review recorded.',
    notTraded: 'That day has not traded yet.',
    dayMissing: 'Choose a day.',
    recent: 'Recorded reviews',
    none: 'No reviews recorded yet.',
    by: 'Entered',
  },
  months: {
    title: 'Incentive months',
    lead: "Each month's total per crew member. Close a month after it ends to list its totals for payroll.",
    month: 'Month',
    states: { open: 'Open', 'awaiting sign-off': 'Waiting for sign-off', final: 'Final' },
    crewMember: 'Crew member',
    earned: 'Earned',
    total: 'Total',
    close: 'Close month',
    closing: 'Closing…',
    closed: 'Month closed.',
    notOver: 'A month closes only after its last day.',
    signOff: 'Sign off',
    signedOff: 'Signed off. The totals are final.',
    none: 'No month has been closed yet.',
    open: 'Close a month',
  },
};

const zh: IncentivesStrings = {
  common: { loadFailed: '无法载入奖励。', failed: '未能完成，请重试。', saving: '正在保存…', unnamed: '未命名', noOutlets: '集团还没有门店。' },
  measures: { 'department on time': '当班期间所属部门的订单准时', 'outlet on time': '当天门店的订单准时', 'no bad review': '当天没有差评' },
  wallet: { label: '奖励', thisMonth: '本月已获得', lastShift: '上一班', met: (amount) => `达标，+${amount}`, notMet: (rate) => (rate === null ? '未达标' : `未达标（准时 ${String(rate)}%）`) },
  rules: {
    title: '奖励规则',
    lead: '员工每班和团队可获得的奖励。更改从下一个营业日起生效；已完成的班次保留原结果。',
    rule: '规则',
    name: '名称',
    measure: '衡量标准',
    target: '准时目标（%）',
    targetHint: (min, max) => `${String(min)} 至 ${String(max)} 的整数。`,
    amount: '奖励（RM）',
    amountHint: (max) => `每次达标最多 ${max}。`,
    outlets: '门店',
    everyOutlet: '所有门店',
    remove: '删除',
    add: '添加规则',
    cap: '每位员工每月上限（RM）',
    capHint: (max) => `最多 ${max}。钱包达到上限后当月不再累计。`,
    stars: '低于此星级为差评',
    starsHint: (min, max) => `${String(min)} 至 ${String(max)}。`,
    signOff: '总额需经理签核后才进入薪资',
    signOffHint: '关闭：月份结算后即为最终。',
    save: '保存规则',
    saved: '已保存。规则自下一个营业日起生效。',
    inForce: (from) => `这些规则自 ${from} 起生效。`,
    nameMissing: '请为每条规则命名。',
    namedTwice: '有两条规则同名。',
    targetInvalid: '请输入 1 至 100 的目标。',
    amountInvalid: '请输入限额内的金额。',
    capInvalid: '请输入限额内的上限。',
    starsInvalid: '请从列表中选择星级。',
  },
  reviews: {
    title: 'Google 评价',
    lead: '按评价当天输入每条 Google 评价的星级。当天没有差评即达成团队评价规则。',
    outlet: '门店',
    day: '日期',
    stars: '星级',
    record: '记录评价',
    recorded: '评价已记录。',
    notTraded: '那一天尚未营业。',
    dayMissing: '请选择日期。',
    recent: '已记录的评价',
    none: '尚未记录评价。',
    by: '录入时间',
  },
  months: {
    title: '奖励月份',
    lead: '每月每位员工的总额。月份结束后结算，列出总额以供薪资使用。',
    month: '月份',
    states: { open: '进行中', 'awaiting sign-off': '等待签核', final: '最终' },
    crewMember: '员工',
    earned: '获得',
    total: '合计',
    close: '结算月份',
    closing: '正在结算…',
    closed: '月份已结算。',
    notOver: '月份须在最后一天之后才能结算。',
    signOff: '签核',
    signedOff: '已签核，总额为最终。',
    none: '尚未结算任何月份。',
    open: '结算月份',
  },
};

const ms: IncentivesStrings = {
  common: { loadFailed: 'Tidak dapat memuatkan insentif.', failed: 'Tidak berjaya. Cuba lagi.', saving: 'Menyimpan…', unnamed: 'Tiada nama', noOutlets: 'Kumpulan ini belum ada cawangan.' },
  measures: { 'department on time': 'Pesanan jabatan mereka tepat masa sepanjang syif', 'outlet on time': 'Pesanan cawangan tepat masa pada hari itu', 'no bad review': 'Tiada ulasan Google yang buruk pada hari itu' },
  wallet: { label: 'Insentif', thisMonth: 'Diperoleh bulan ini', lastShift: 'Syif terakhir', met: (amount) => `Dicapai, +${amount}`, notMet: (rate) => (rate === null ? 'Tidak dicapai' : `Tidak dicapai (${String(rate)}% tepat masa)`) },
  rules: {
    title: 'Peraturan insentif',
    lead: 'Apa yang diperoleh setiap kru untuk syif dan untuk pasukan. Perubahan berkuat kuasa dari hari perniagaan seterusnya; syif lalu kekal keputusannya.',
    rule: 'Peraturan',
    name: 'Nama',
    measure: 'Ukuran',
    target: 'Sasaran tepat masa (%)',
    targetHint: (min, max) => `Nombor bulat dari ${String(min)} hingga ${String(max)}.`,
    amount: 'Ganjaran (RM)',
    amountHint: (max) => `Sehingga ${max} setiap kali dicapai.`,
    outlets: 'Cawangan',
    everyOutlet: 'Semua cawangan',
    remove: 'Buang',
    add: 'Tambah peraturan',
    cap: 'Had bulanan setiap kru (RM)',
    capHint: (max) => `Sehingga ${max}. Tiada lagi ganjaran bulan itu setelah dompet mencapainya.`,
    stars: 'Ulasan buruk jika bawah (bintang)',
    starsHint: (min, max) => `Dari ${String(min)} hingga ${String(max)}.`,
    signOff: 'Jumlah menunggu pengurus meluluskan sebelum gaji',
    signOffHint: 'Mati: bulan menjadi muktamad sebaik ditutup.',
    save: 'Simpan peraturan',
    saved: 'Disimpan. Peraturan berkuat kuasa dari hari perniagaan seterusnya.',
    inForce: (from) => `Peraturan ini berkuat kuasa dari ${from}.`,
    nameMissing: 'Namakan setiap peraturan.',
    namedTwice: 'Dua peraturan mempunyai nama yang sama.',
    targetInvalid: 'Masukkan sasaran dari 1 hingga 100.',
    amountInvalid: 'Masukkan jumlah dalam had.',
    capInvalid: 'Masukkan had dalam lingkungan yang dibenarkan.',
    starsInvalid: 'Pilih bintang daripada senarai.',
  },
  reviews: {
    title: 'Ulasan Google',
    lead: 'Masukkan bintang setiap ulasan Google mengikut hari ia ditulis. Peraturan ulasan pasukan dicapai pada hari tanpa ulasan buruk.',
    outlet: 'Cawangan',
    day: 'Hari',
    stars: 'Bintang',
    record: 'Rekod ulasan',
    recorded: 'Ulasan direkodkan.',
    notTraded: 'Hari itu belum berniaga.',
    dayMissing: 'Pilih hari.',
    recent: 'Ulasan yang direkodkan',
    none: 'Belum ada ulasan direkodkan.',
    by: 'Dimasukkan',
  },
  months: {
    title: 'Bulan insentif',
    lead: 'Jumlah setiap kru bagi setiap bulan. Tutup bulan selepas ia tamat untuk menyenaraikan jumlah bagi gaji.',
    month: 'Bulan',
    states: { open: 'Dibuka', 'awaiting sign-off': 'Menunggu kelulusan', final: 'Muktamad' },
    crewMember: 'Kru',
    earned: 'Diperoleh',
    total: 'Jumlah',
    close: 'Tutup bulan',
    closing: 'Menutup…',
    closed: 'Bulan ditutup.',
    notOver: 'Bulan hanya boleh ditutup selepas hari terakhirnya.',
    signOff: 'Luluskan',
    signedOff: 'Diluluskan. Jumlah adalah muktamad.',
    none: 'Belum ada bulan yang ditutup.',
    open: 'Tutup bulan',
  },
};

export const t: IncentivesStrings = byLocale({ en, zh, ms });
