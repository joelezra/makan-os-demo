import { byLocale } from '@makan/command-center/kit';
import type { TokenKind } from '../domain/values.ts';

/** A number as the page writes it (MarketFormat's count). */
type Count = (value: number) => string;
/** Runs of consecutive numbers, as rangesOf answers them. */
type Ranges = readonly { readonly from: number; readonly to: number }[];

/** Every word token-pool's page shows, one object per locale of the same type. */
export interface TokenPoolStrings {
  readonly pool: {
    /** The page's title. */
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly retry: string;
    readonly outlet: string;
    readonly testOutlet: (name: string) => string;
    readonly noOutlets: string;
    /** Each kind's section title, the kind in a sentence ("make clips"), and one token by its number ("Clip 12"). */
    readonly kinds: Readonly<Record<TokenKind, { readonly title: string; readonly one: string; readonly many: string; readonly named: (number: number) => string }>>;
    /** What is printed on a sticker beside its number: capitals A to Z only, the PDF and PNG lettering has no other shapes. */
    readonly stickerLabel: Readonly<Record<TokenKind, string>>;
    readonly made: string;
    readonly numbers: string;
    /** Runs of numbers as a list, "1 to 11, 13 to 30". */
    readonly ranges: (ranges: Ranges, count: Count) => string;
    /** Runs of numbers in a sentence, "3, 5 and 31 to 47". */
    readonly listed: (ranges: Ranges, count: Count) => string;
    /** Under an empty kind: the kiosk accepts no sticker of it until some are made (token-pool-page.md section 4). */
    readonly noneYet: (many: string, one: string) => string;
    readonly make: {
      readonly title: string;
      readonly button: (many: string) => string;
      readonly more: string;
      readonly count: string;
      /** The confirm line: the numbers the run will get, the lowest free first. */
      readonly confirm: (many: string, numbers: string) => string;
      readonly yes: string;
      readonly cancel: string;
      readonly making: string;
      readonly invalid: (most: number, count: Count) => string;
      readonly notEnough: (free: number, many: string, count: Count) => string;
      readonly done: (many: string, numbers: string) => string;
    };
    readonly remove: {
      readonly title: string;
      readonly number: string;
      readonly submit: string;
      readonly invalid: string;
      readonly notThere: (named: string) => string;
      /** The number holds another sticker than the one the page showed: someone deleted it and made it again meanwhile. */
      readonly changed: (named: string) => string;
      readonly confirm: (named: string) => string;
      readonly yes: string;
      readonly cancel: string;
      readonly deleting: string;
      readonly done: (named: string) => string;
    };
    readonly print: {
      readonly title: string;
      readonly which: string;
      readonly justMade: (numbers: string) => string;
      readonly all: string;
      readonly range: string;
      readonly from: string;
      readonly to: string;
      readonly size: string;
      readonly sizeMm: (mm: number) => string;
      readonly pdf: string;
      readonly zip: string;
      readonly nothing: string;
      /** At download, the numbers picked were all deleted since the page read the pool. */
      readonly goneSince: string;
      readonly invalidRange: string;
      readonly summary: (stickers: number, pages: number, count: Count) => string;
      /** A sheet's heading: the outlet, the kind and the numbers on that page, and the sticker size. */
      readonly heading: (outlet: string, title: string, ranges: string, mm: number) => string;
      readonly printNote: string;
      readonly checkLabel: string;
    };
    readonly failed: string;
  };
}

/** "3, 5 and 31 to 47": every run but the last joined by `comma`, the last by `and`. */
function sentence(parts: readonly string[], comma: string, and: string): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(comma)}${and}${parts.at(-1) ?? ''}`;
}

const runs = (ranges: Ranges, count: Count, to: string): readonly string[] => ranges.map((range) => (range.from === range.to ? count(range.from) : `${count(range.from)}${to}${count(range.to)}`));

const en: TokenPoolStrings = {
  pool: {
    title: 'Buzzers and clips',
    lead: "Make each outlet's buzzers and clips, and print their QR stickers. The kiosk accepts only the stickers made here.",
    loading: 'Loading the buzzers and clips',
    loadFailed: "The buzzers and clips didn't load. Try again.",
    retry: 'Try again',
    outlet: 'Outlet',
    testOutlet: (name) => `${name} (test)`,
    noOutlets: 'This group has no outlet yet. Add one in the group settings first.',
    kinds: {
      buzzer: { title: 'Buzzers', one: 'buzzer', many: 'buzzers', named: (number) => `Buzzer ${String(number)}` },
      clip: { title: 'Clips', one: 'clip', many: 'clips', named: (number) => `Clip ${String(number)}` },
    },
    stickerLabel: { buzzer: 'BUZZER', clip: 'CLIP' },
    made: 'Total',
    numbers: 'Numbers',
    ranges: (ranges, count) => runs(ranges, count, ' to ').join(', '),
    listed: (ranges, count) => sentence(runs(ranges, count, ' to '), ', ', ' and '),
    noneYet: (many, one) => `No ${many} yet. The kiosk accepts no ${one} stickers until you make some.`,
    make: {
      title: 'Make',
      button: (many) => `Make ${many}`,
      more: 'Make more',
      count: 'How many to make',
      confirm: (many, numbers) => `This makes ${many} ${numbers}.`,
      yes: 'Make them',
      cancel: 'Cancel',
      making: 'Making',
      invalid: (most, count) => `Enter a number from 1 to ${count(most)}.`,
      notEnough: (free, many, count) => (free === 0 ? `Every number up to 999 is taken. Delete some ${many} first.` : `Only ${count(free)} numbers are free. Make fewer, or delete some ${many} first.`),
      done: (many, numbers) => `Made ${many} ${numbers}.`,
    },
    remove: {
      title: 'Delete a number',
      number: 'Number',
      submit: 'Delete',
      invalid: 'Enter the number on the sticker.',
      notThere: (named) => `There is no ${named.toLowerCase()} at this outlet.`,
      changed: (named) => `${named} has a new sticker since this page showed it, so nothing was deleted. Check the number and try again.`,
      confirm: (named) => `Delete ${named.toLowerCase()}? Its sticker stops working at the kiosk. If you make its number again, it gets a new sticker.`,
      yes: 'Delete it',
      cancel: 'Cancel',
      deleting: 'Deleting',
      done: (named) => `${named} is deleted.`,
    },
    print: {
      title: 'Print stickers',
      which: 'Which numbers',
      justMade: (numbers) => `The ones just made (${numbers})`,
      all: 'All of them',
      range: 'From one number to another',
      from: 'From',
      to: 'To',
      size: 'Sticker size',
      sizeMm: (mm) => `${String(mm)} mm`,
      pdf: 'Download A4 sheet (PDF)',
      zip: 'Download pictures (ZIP)',
      nothing: 'There is nothing to print there.',
      goneSince: 'Nothing to print: those numbers were deleted since this page showed them.',
      invalidRange: 'Enter numbers from 1 to 999, the first not above the last.',
      summary: (stickers, pages, count) => `${count(stickers)} ${stickers === 1 ? 'sticker' : 'stickers'} on ${count(pages)} ${pages === 1 ? 'page' : 'pages'}.`,
      heading: (outlet, title, ranges, mm) => `${outlet} - ${title} ${ranges} - ${String(mm)} mm`,
      printNote: 'Print at 100% (actual size)',
      checkLabel: '50 mm',
    },
    failed: "That didn't go through. Try again.",
  },
};

const ms: TokenPoolStrings = {
  pool: {
    title: 'Buzzer dan klip',
    lead: 'Buat buzzer dan klip bagi setiap cawangan, dan cetak pelekat QR-nya. Kiosk hanya menerima pelekat yang dibuat di sini.',
    loading: 'Sedang memuatkan buzzer dan klip',
    loadFailed: 'Buzzer dan klip gagal dimuatkan. Cuba lagi.',
    retry: 'Cuba lagi',
    outlet: 'Cawangan',
    testOutlet: (name) => `${name} (ujian)`,
    noOutlets: 'Kumpulan ini belum ada cawangan. Tambah satu dalam tetapan kumpulan dahulu.',
    kinds: {
      buzzer: { title: 'Buzzer', one: 'buzzer', many: 'buzzer', named: (number) => `Buzzer ${String(number)}` },
      clip: { title: 'Klip', one: 'klip', many: 'klip', named: (number) => `Klip ${String(number)}` },
    },
    stickerLabel: { buzzer: 'BUZZER', clip: 'CLIP' },
    made: 'Jumlah',
    numbers: 'Nombor',
    ranges: (ranges, count) => runs(ranges, count, ' hingga ').join(', '),
    listed: (ranges, count) => sentence(runs(ranges, count, ' hingga '), ', ', ' dan '),
    noneYet: (many, one) => `Belum ada ${many}. Kiosk tidak menerima pelekat ${one} sehingga anda membuatnya.`,
    make: {
      title: 'Buat',
      button: (many) => `Buat ${many}`,
      more: 'Buat lagi',
      count: 'Berapa banyak untuk dibuat',
      confirm: (many, numbers) => `Ini akan membuat ${many} ${numbers}.`,
      yes: 'Ya, buat',
      cancel: 'Batal',
      making: 'Sedang membuat',
      invalid: (most, count) => `Masukkan nombor dari 1 hingga ${count(most)}.`,
      notEnough: (free, many, count) => (free === 0 ? `Semua nombor hingga 999 sudah digunakan. Padam beberapa ${many} dahulu.` : `Hanya ${count(free)} nombor yang masih kosong. Buat kurang, atau padam beberapa ${many} dahulu.`),
      done: (many, numbers) => `${many.charAt(0).toUpperCase()}${many.slice(1)} ${numbers} sudah dibuat.`,
    },
    remove: {
      title: 'Padam nombor',
      number: 'Nombor',
      submit: 'Padam',
      invalid: 'Masukkan nombor pada pelekat.',
      notThere: (named) => `${named} tiada di cawangan ini.`,
      changed: (named) => `${named} sudah mendapat pelekat baharu sejak halaman ini memaparkannya, jadi tiada yang dipadam. Semak nombor itu dan cuba lagi.`,
      confirm: (named) => `Padam ${named.toLowerCase()}? Pelekatnya tidak lagi diterima di kiosk. Jika nombor ini dibuat semula, ia mendapat pelekat baharu.`,
      yes: 'Ya, padam',
      cancel: 'Batal',
      deleting: 'Sedang memadam',
      done: (named) => `${named} sudah dipadam.`,
    },
    print: {
      title: 'Cetak pelekat',
      which: 'Nombor untuk dicetak',
      justMade: (numbers) => `Yang baru dibuat (${numbers})`,
      all: 'Semuanya',
      range: 'Dari satu nombor ke nombor lain',
      from: 'Dari',
      to: 'Hingga',
      size: 'Saiz pelekat',
      sizeMm: (mm) => `${String(mm)} mm`,
      pdf: 'Muat turun helaian A4 (PDF)',
      zip: 'Muat turun gambar (ZIP)',
      nothing: 'Tiada apa untuk dicetak di situ.',
      goneSince: 'Tiada apa untuk dicetak: nombor itu sudah dipadam sejak halaman ini memaparkannya.',
      invalidRange: 'Masukkan nombor dari 1 hingga 999. Nombor pertama tidak boleh melebihi nombor akhir.',
      summary: (stickers, pages, count) => `${count(stickers)} pelekat pada ${count(pages)} halaman.`,
      heading: (outlet, title, ranges, mm) => `${outlet} - ${title} ${ranges} - ${String(mm)} mm`,
      printNote: 'Cetak pada skala 100% (saiz sebenar)',
      checkLabel: '50 mm',
    },
    failed: 'Tindakan itu tidak berjaya. Cuba lagi.',
  },
};

const zh: TokenPoolStrings = {
  pool: {
    title: '呼叫器与碗夹',
    lead: '为各分店制作呼叫器和碗夹，并打印它们的 QR 贴纸。点餐机只接受在这里制作的贴纸。',
    loading: '正在加载呼叫器和碗夹',
    loadFailed: '无法加载呼叫器和碗夹，请重试。',
    retry: '重试',
    outlet: '分店',
    testOutlet: (name) => `${name}（测试）`,
    noOutlets: '这个集团还没有分店。请先在集团设置中添加。',
    kinds: {
      buzzer: { title: '呼叫器', one: '呼叫器', many: '呼叫器', named: (number) => `呼叫器 ${String(number)} 号` },
      clip: { title: '碗夹', one: '碗夹', many: '碗夹', named: (number) => `碗夹 ${String(number)} 号` },
    },
    stickerLabel: { buzzer: 'BUZZER', clip: 'CLIP' },
    made: '总数',
    numbers: '号码',
    ranges: (ranges, count) => runs(ranges, count, ' 至 ').join('、'),
    listed: (ranges, count) => sentence(runs(ranges, count, ' 至 '), '、', ' 和 '),
    noneYet: (many) => `还没有${many}。制作之前，点餐机不接受任何${many}贴纸。`,
    make: {
      title: '制作',
      button: (many) => `制作${many}`,
      more: '再制作',
      count: '制作数量',
      confirm: (many, numbers) => `将制作${many} ${numbers} 号。`,
      yes: '确认制作',
      cancel: '取消',
      making: '正在制作',
      invalid: (most, count) => `请输入 1 至 ${count(most)} 之间的数字。`,
      notEnough: (free, many, count) => (free === 0 ? `999 以内的号码都已使用。请先删除一些${many}。` : `只剩 ${count(free)} 个空号码。请少做一些，或先删除一些${many}。`),
      done: (many, numbers) => `已制作${many} ${numbers} 号。`,
    },
    remove: {
      title: '删除号码',
      number: '号码',
      submit: '删除',
      invalid: '请输入贴纸上的号码。',
      notThere: (named) => `这个分店没有${named}。`,
      changed: (named) => `${named}在此页面显示后已换了新贴纸，所以没有删除任何东西。请检查号码后再试。`,
      confirm: (named) => `删除${named}？它的贴纸在点餐机上将不再有效。之后再制作这个号码，会得到新的贴纸。`,
      yes: '确认删除',
      cancel: '取消',
      deleting: '正在删除',
      done: (named) => `${named}已删除。`,
    },
    print: {
      title: '打印贴纸',
      which: '选择号码',
      justMade: (numbers) => `刚制作的（${numbers}）`,
      all: '全部',
      range: '指定号码范围',
      from: '起始号码',
      to: '结束号码',
      size: '贴纸尺寸',
      sizeMm: (mm) => `${String(mm)} mm`,
      pdf: '下载 A4 排版（PDF）',
      zip: '下载图片（ZIP）',
      nothing: '这个范围内没有可打印的贴纸。',
      goneSince: '没有可打印的贴纸：这些号码在此页面显示后已被删除。',
      invalidRange: '请输入 1 至 999 之间的号码，起始号码不可大于结束号码。',
      summary: (stickers, pages, count) => `共 ${count(stickers)} 张贴纸，${count(pages)} 页。`,
      heading: (outlet, title, ranges, mm) => `${outlet} - ${title} ${ranges} - ${String(mm)} mm`,
      printNote: '请以 100% 比例打印（实际尺寸）',
      checkLabel: '50 mm',
    },
    failed: '操作没有成功，请重试。',
  },
};

export const t: TokenPoolStrings = byLocale({ en, zh, ms });

/**
 * The words printed on a sticker sheet. The PDF's font (Helvetica) holds Latin
 * letters only, so a sheet made in Chinese takes the English words; Malay is
 * Latin and prints as it reads on the page.
 */
export const sheet: TokenPoolStrings['pool'] = byLocale({ en: en.pool, zh: en.pool, ms: ms.pool });
