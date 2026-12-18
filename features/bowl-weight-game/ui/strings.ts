import { byLocale } from '@makan/command-center/kit';

/** Every word the game's command center pages show, one object per locale of the same type. */
export interface BowlWeightGameStrings {
  readonly nav: { readonly settings: string; readonly results: string };
  readonly settings: {
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly notAllowed: string;
    readonly saveFailed: string;
    readonly saved: string;
    readonly weights: {
      readonly title: string;
      readonly lead: string;
      readonly empty: string;
      readonly ingredient: string;
      readonly grams: string;
      readonly gramsOf: (name: string) => string;
      readonly invalid: (min: number, max: number) => string;
      readonly save: string;
      readonly saving: string;
      readonly inGame: (count: number) => string;
    };
    readonly rules: {
      readonly title: string;
      readonly lead: string;
      readonly practiceRounds: string;
      readonly practiceHint: string;
      readonly realRounds: string;
      readonly realHint: string;
      readonly period: string;
      readonly periods: Readonly<Record<'day' | 'week' | 'month', string>>;
      readonly signIn: string;
      readonly signInHint: string;
      readonly yes: string;
      readonly no: string;
      readonly save: string;
      readonly saving: string;
    };
    readonly rewards: {
      readonly title: string;
      readonly lead: string;
      readonly noCampaign: string;
      readonly campaign: string;
      readonly tier: (n: number) => string;
      readonly within: string;
      readonly withinHint: string;
      readonly offer: string;
      readonly noOffer: string;
      readonly addTier: string;
      readonly removeTier: string;
      readonly rewardsADay: string;
      readonly rewardsHint: string;
      readonly save: string;
      readonly saving: string;
      readonly invalidWithin: string;
      readonly notGrowing: string;
      readonly refused: Readonly<Record<'unknown campaign' | 'not a game campaign' | 'offer not in campaign', string>>;
    };
  };
  readonly results: {
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly opens: { readonly title: string; readonly date: string; readonly opens: string; readonly qr: string; readonly link: string; readonly challenge: string; readonly empty: string };
    readonly guesses: { readonly title: string; readonly when: string; readonly round: string; readonly rounds: Readonly<Record<'practice' | 'real', string>>; readonly bowl: string; readonly guess: string; readonly offBy: string; readonly player: string; readonly empty: string };
    readonly leaderboard: { readonly title: string; readonly rank: string; readonly player: string; readonly offBy: string; readonly empty: string };
    readonly challenges: { readonly title: string; readonly code: string; readonly toBeat: string; readonly cameIn: string; readonly played: string; readonly empty: string };
    readonly grams: (grams: number) => string;
    readonly percent: (bp: number) => string;
  };
}

const percentOf = (bp: number) => (bp / 100).toFixed(bp % 100 === 0 ? 0 : 1);

const en: BowlWeightGameStrings = {
  nav: { settings: 'Bowl weight game', results: 'Game results' },
  settings: {
    title: 'Bowl weight game',
    lead: 'Players fill a bowl kiap by kiap and guess its weight. The closer the guess, the better the reward.',
    loading: 'Loading the game…',
    loadFailed: 'Could not load the game settings.',
    notAllowed: 'Only the owner or the operations manager can change the game.',
    saveFailed: 'Could not save. Try again.',
    saved: 'Saved.',
    weights: {
      title: 'Grams per kiap',
      lead: 'How many grams one kiap of the tongs picks up, for each ingredient. Players never see these. Leave one blank to keep that ingredient out of the game.',
      empty: 'The menu has no ingredients yet. Add them on the Menu page first.',
      ingredient: 'Ingredient',
      grams: 'Grams per kiap',
      gramsOf: (name) => `Grams per kiap of ${name}`,
      invalid: (min, max) => `Type whole grams from ${String(min)} to ${String(max)}, or leave it blank.`,
      save: 'Save the weights',
      saving: 'Saving the weights…',
      inGame: (count) => (count === 1 ? '1 ingredient in the game' : `${String(count)} ingredients in the game`),
    },
    rules: {
      title: 'How the game runs',
      lead: 'Practice rounds win nothing and stay off the leaderboard.',
      practiceRounds: 'Practice rounds a day',
      practiceHint: 'From 0 to 2',
      realRounds: 'Real rounds a day',
      realHint: 'From 1 to 5. A member counts across every phone they sign in on.',
      period: 'Leaderboard',
      periods: { day: 'Starts again each day', week: 'Starts again each Monday', month: 'Starts again each month' },
      signIn: 'Sign in before the real round',
      signInHint: 'Players join or sign in with their phone before the round that can win. Turn this off and anyone can play, but only members can claim a reward.',
      yes: 'On',
      no: 'Off',
      save: 'Save how the game runs',
      saving: 'Saving…',
    },
    rewards: {
      title: 'Rewards',
      lead: 'Each reward is a voucher of a game campaign. A guess wins the reward of the closest tier it reaches.',
      noCampaign: 'There is no game campaign yet. On the Campaigns page, make a campaign that gives by the game, with a voucher for each reward.',
      campaign: 'Game campaign',
      tier: (n) => `Reward ${String(n)}`,
      within: 'Guess within (%)',
      withinHint: "Of the bowl's real weight: 0 is an exact guess",
      offer: 'Voucher',
      noOffer: 'Pick a voucher',
      addTier: 'Add a reward',
      removeTier: 'Remove',
      rewardsADay: 'Rewards a member can claim a day',
      rewardsHint: 'From 1 to 5',
      save: 'Save the rewards',
      saving: 'Saving the rewards…',
      invalidWithin: 'Type a percent from 0 to 100, with at most two decimals.',
      notGrowing: 'Each reward needs a wider percent than the one before it.',
      refused: {
        'unknown campaign': 'That campaign has ended. Pick another.',
        'not a game campaign': 'That campaign does not give by the game. Pick another.',
        'offer not in campaign': 'A voucher is no longer in the campaign. Pick the vouchers again.',
      },
    },
  },
  results: {
    title: 'Game results',
    lead: 'Who played, how close they got, and who came in through a friend’s challenge.',
    loading: 'Loading the results…',
    loadFailed: 'Could not load the results.',
    opens: { title: 'Players by day', date: 'Day', opens: 'Opened the game', qr: 'By QR', link: 'By link', challenge: 'By a friend’s challenge', empty: 'Nobody has opened the game yet.' },
    guesses: { title: 'Latest guesses', when: 'When', round: 'Round', rounds: { practice: 'Practice', real: 'Real' }, bowl: 'Bowl', guess: 'Guess', offBy: 'Off by', player: 'Player', empty: 'No guesses yet.' },
    leaderboard: { title: 'Leaderboard now', rank: '#', player: 'Player', offBy: 'Off by', empty: 'No real rounds in this period yet.' },
    challenges: { title: 'Challenges', code: 'Code', toBeat: 'To beat', cameIn: 'Opened', played: 'Played', empty: 'No challenges sent yet.' },
    grams: (grams) => `${String(grams)} g`,
    percent: (bp) => `${percentOf(bp)}%`,
  },
};

const zh: BowlWeightGameStrings = {
  nav: { settings: '猜碗重游戏', results: '游戏结果' },
  settings: {
    title: '猜碗重游戏',
    lead: '玩家一夹一夹装满一碗，再猜它有多重。猜得越准，奖励越好。',
    loading: '正在载入游戏…',
    loadFailed: '无法载入游戏设置。',
    notAllowed: '只有老板或营运经理可以更改游戏。',
    saveFailed: '无法保存。请再试一次。',
    saved: '已保存。',
    weights: {
      title: '每夹克数',
      lead: '每种食材夹子夹一次有多少克。玩家看不到这些数字。留空就不放进游戏。',
      empty: '菜单还没有食材。请先在菜单页面添加。',
      ingredient: '食材',
      grams: '每夹克数',
      gramsOf: (name) => `${name}每夹克数`,
      invalid: (min, max) => `请输入 ${String(min)} 至 ${String(max)} 的整数克，或留空。`,
      save: '保存克数',
      saving: '正在保存克数…',
      inGame: (count) => `游戏里有 ${String(count)} 种食材`,
    },
    rules: {
      title: '游戏规则',
      lead: '练习回合没有奖励，也不上排行榜。',
      practiceRounds: '每天练习回合',
      practiceHint: '0 至 2',
      realRounds: '每天正式回合',
      realHint: '1 至 5。会员在任何手机登录都一起计算。',
      period: '排行榜',
      periods: { day: '每天重新开始', week: '每周一重新开始', month: '每月重新开始' },
      signIn: '正式回合前要登录',
      signInHint: '玩家在可以赢奖励的回合前，用手机加入或登录会员。关闭后任何人都能玩，但只有会员能领取奖励。',
      yes: '开启',
      no: '关闭',
      save: '保存游戏规则',
      saving: '正在保存…',
    },
    rewards: {
      title: '奖励',
      lead: '每个奖励都是游戏活动的优惠券。猜测达到的最准一级就送那一级的优惠券。',
      noCampaign: '还没有游戏活动。请在活动页面建立一个以游戏派送的活动，每个奖励一张优惠券。',
      campaign: '游戏活动',
      tier: (n) => `奖励 ${String(n)}`,
      within: '误差在（%）以内',
      withinHint: '以碗的真实重量计算：0 是完全猜中',
      offer: '优惠券',
      noOffer: '选择优惠券',
      addTier: '添加奖励',
      removeTier: '移除',
      rewardsADay: '会员每天可领取的奖励',
      rewardsHint: '1 至 5',
      save: '保存奖励',
      saving: '正在保存奖励…',
      invalidWithin: '请输入 0 至 100 的百分比，最多两位小数。',
      notGrowing: '每个奖励的百分比都要比前一个大。',
      refused: {
        'unknown campaign': '这个活动已结束。请选择另一个。',
        'not a game campaign': '这个活动不是以游戏派送。请选择另一个。',
        'offer not in campaign': '有优惠券已不在活动里。请重新选择优惠券。',
      },
    },
  },
  results: {
    title: '游戏结果',
    lead: '谁玩了、猜得多准，以及谁因朋友的挑战而来。',
    loading: '正在载入结果…',
    loadFailed: '无法载入结果。',
    opens: { title: '每天玩家', date: '日期', opens: '打开游戏', qr: '扫二维码', link: '点链接', challenge: '朋友挑战', empty: '还没有人打开游戏。' },
    guesses: { title: '最新猜测', when: '时间', round: '回合', rounds: { practice: '练习', real: '正式' }, bowl: '碗重', guess: '猜测', offBy: '误差', player: '玩家', empty: '还没有猜测。' },
    leaderboard: { title: '当前排行榜', rank: '#', player: '玩家', offBy: '误差', empty: '这期还没有正式回合。' },
    challenges: { title: '挑战', code: '代码', toBeat: '要打败', cameIn: '打开', played: '玩了', empty: '还没有人发出挑战。' },
    grams: (grams) => `${String(grams)} 克`,
    percent: (bp) => `${percentOf(bp)}%`,
  },
};

const ms: BowlWeightGameStrings = {
  nav: { settings: 'Permainan berat mangkuk', results: 'Keputusan permainan' },
  settings: {
    title: 'Permainan berat mangkuk',
    lead: 'Pemain mengisi mangkuk sekepit demi sekepit dan meneka beratnya. Lebih tepat tekaan, lebih baik ganjarannya.',
    loading: 'Memuatkan permainan…',
    loadFailed: 'Tidak dapat memuatkan tetapan permainan.',
    notAllowed: 'Hanya pemilik atau pengurus operasi boleh menukar permainan.',
    saveFailed: 'Tidak dapat menyimpan. Cuba lagi.',
    saved: 'Disimpan.',
    weights: {
      title: 'Gram sekepit',
      lead: 'Berapa gram sekali kepit penyepit untuk setiap bahan. Pemain tidak nampak angka ini. Biarkan kosong untuk tidak memasukkan bahan itu.',
      empty: 'Menu belum ada bahan. Tambah dahulu di halaman Menu.',
      ingredient: 'Bahan',
      grams: 'Gram sekepit',
      gramsOf: (name) => `Gram sekepit ${name}`,
      invalid: (min, max) => `Taip gram penuh dari ${String(min)} hingga ${String(max)}, atau biarkan kosong.`,
      save: 'Simpan berat',
      saving: 'Menyimpan berat…',
      inGame: (count) => `${String(count)} bahan dalam permainan`,
    },
    rules: {
      title: 'Cara permainan berjalan',
      lead: 'Pusingan latihan tidak memenangi apa-apa dan tidak masuk papan pendahulu.',
      practiceRounds: 'Pusingan latihan sehari',
      practiceHint: 'Dari 0 hingga 2',
      realRounds: 'Pusingan sebenar sehari',
      realHint: 'Dari 1 hingga 5. Ahli dikira merentasi setiap telefon yang mereka log masuk.',
      period: 'Papan pendahulu',
      periods: { day: 'Bermula semula setiap hari', week: 'Bermula semula setiap Isnin', month: 'Bermula semula setiap bulan' },
      signIn: 'Log masuk sebelum pusingan sebenar',
      signInHint: 'Pemain menyertai atau log masuk dengan telefon sebelum pusingan yang boleh menang. Jika dimatikan, sesiapa boleh bermain, tetapi hanya ahli boleh menuntut ganjaran.',
      yes: 'Hidup',
      no: 'Mati',
      save: 'Simpan cara permainan',
      saving: 'Menyimpan…',
    },
    rewards: {
      title: 'Ganjaran',
      lead: 'Setiap ganjaran ialah baucar kempen permainan. Tekaan memenangi ganjaran peringkat paling tepat yang dicapainya.',
      noCampaign: 'Belum ada kempen permainan. Di halaman Kempen, buat kempen yang memberi melalui permainan, dengan baucar untuk setiap ganjaran.',
      campaign: 'Kempen permainan',
      tier: (n) => `Ganjaran ${String(n)}`,
      within: 'Tekaan dalam (%)',
      withinHint: 'Daripada berat sebenar mangkuk: 0 ialah tekaan tepat',
      offer: 'Baucar',
      noOffer: 'Pilih baucar',
      addTier: 'Tambah ganjaran',
      removeTier: 'Buang',
      rewardsADay: 'Ganjaran yang boleh dituntut ahli sehari',
      rewardsHint: 'Dari 1 hingga 5',
      save: 'Simpan ganjaran',
      saving: 'Menyimpan ganjaran…',
      invalidWithin: 'Taip peratus dari 0 hingga 100, paling banyak dua tempat perpuluhan.',
      notGrowing: 'Setiap ganjaran perlukan peratus yang lebih besar daripada sebelumnya.',
      refused: {
        'unknown campaign': 'Kempen itu sudah tamat. Pilih yang lain.',
        'not a game campaign': 'Kempen itu tidak memberi melalui permainan. Pilih yang lain.',
        'offer not in campaign': 'Ada baucar yang sudah tiada dalam kempen. Pilih baucar semula.',
      },
    },
  },
  results: {
    title: 'Keputusan permainan',
    lead: 'Siapa bermain, betapa tepat tekaan mereka, dan siapa datang melalui cabaran rakan.',
    loading: 'Memuatkan keputusan…',
    loadFailed: 'Tidak dapat memuatkan keputusan.',
    opens: { title: 'Pemain mengikut hari', date: 'Hari', opens: 'Membuka permainan', qr: 'Melalui QR', link: 'Melalui pautan', challenge: 'Melalui cabaran rakan', empty: 'Belum ada yang membuka permainan.' },
    guesses: { title: 'Tekaan terkini', when: 'Bila', round: 'Pusingan', rounds: { practice: 'Latihan', real: 'Sebenar' }, bowl: 'Mangkuk', guess: 'Tekaan', offBy: 'Beza', player: 'Pemain', empty: 'Belum ada tekaan.' },
    leaderboard: { title: 'Papan pendahulu sekarang', rank: '#', player: 'Pemain', offBy: 'Beza', empty: 'Belum ada pusingan sebenar dalam tempoh ini.' },
    challenges: { title: 'Cabaran', code: 'Kod', toBeat: 'Perlu dikalahkan', cameIn: 'Dibuka', played: 'Bermain', empty: 'Belum ada cabaran dihantar.' },
    grams: (grams) => `${String(grams)} g`,
    percent: (bp) => `${percentOf(bp)}%`,
  },
};

export const t: BowlWeightGameStrings = byLocale({ en, zh, ms });
