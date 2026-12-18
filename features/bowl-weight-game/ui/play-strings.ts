import { byLocale } from '@makan/command-center/kit/site';
import { CRM } from '../../crm/domain/values.ts';

/**
 * The game page's words (play.tsx), by locale: apart from the staff pages'
 * strings.ts, so the game's chunk on the ordering site holds none of them.
 * The game shows no price anywhere, so the weighed-food price rule (RM3.50
 * per 50 g wherever a customer sees a price) has nothing to show here.
 */
export interface PlayStrings {
  readonly tabTitle: string;
  readonly band: string;
  readonly loading: string;
  readonly notSetUp: string;
  readonly unknownGroup: string;
  readonly intro: {
    readonly kicker: string;
    readonly title: string;
    readonly lead: string;
    readonly steps: readonly string[];
    readonly practice: (left: number) => string;
    readonly real: string;
    readonly joinToPlay: string;
    readonly membersOnly: string;
    readonly playingAs: (name: string) => string;
    readonly newName: string;
    readonly unclaimed: (reward: string) => string;
  };
  readonly challenge: {
    readonly toBeat: (name: string, offBy: string) => string;
    readonly open: string;
  };
  readonly rewards: { readonly heading: string; readonly within: (share: string) => string };
  readonly board: {
    readonly heading: Readonly<Record<'day' | 'week' | 'month', string>>;
    readonly empty: string;
    readonly you: string;
    readonly offBy: (grams: string) => string;
  };
  readonly build: {
    readonly practiceKicker: string;
    readonly realKicker: string;
    readonly title: string;
    readonly lead: string;
    readonly bowl: (kiaps: number) => string;
    readonly pick: (name: string, picks: number) => string;
    readonly undo: (name: string) => string;
    readonly next: string;
    readonly leave: string;
  };
  readonly guess: {
    readonly title: string;
    readonly label: string;
    readonly less: (by: number) => string;
    readonly more: (by: number) => string;
    readonly submit: string;
    readonly sending: string;
    readonly back: string;
  };
  readonly reveal: {
    readonly practiceKicker: string;
    readonly realKicker: string;
    readonly spotOn: string;
    readonly title: string;
    readonly labels: { readonly guess: string; readonly bowl: string; readonly offBy: string; readonly closeness: string };
    readonly won: (reward: string) => string;
    readonly wouldWin: (reward: string) => string;
    readonly noReward: (share: string) => string;
    readonly playAgain: string;
    readonly playReal: string;
    readonly home: string;
  };
  readonly claim: {
    readonly button: string;
    readonly sending: string;
    readonly done: string;
    readonly vouchers: string;
    readonly joinToClaim: string;
    readonly joinNote: string;
    readonly refused: Readonly<Record<string, string>>;
  };
  readonly card: {
    readonly kicker: string;
    readonly line: (bowl: string) => string;
    readonly exact: (bowl: string) => string;
  };
  readonly share: {
    readonly button: string;
    readonly sending: string;
    readonly title: string;
    readonly text: (offBy: string, bowl: string) => string;
    readonly textNoGuess: string;
    readonly copied: string;
    readonly failed: string;
  };
  readonly refused: {
    readonly noPractice: string;
    readonly noReal: string;
    readonly notMember: string;
    readonly notSetUp: string;
    readonly generic: string;
    readonly offline: string;
    readonly busy: string;
  };
}

const en: PlayStrings = {
  tabTitle: 'Kiap & Guess',
  band: 'Kiap & Guess',
  loading: 'Setting up the tongs…',
  notSetUp: 'The game is not ready yet. Check back soon.',
  unknownGroup: 'This game link does not work. Ask the restaurant for a new one.',
  intro: {
    kicker: 'Kiap. Guess. Win.',
    title: 'Guess your bowl',
    lead: 'Each kiap of the tongs picks up the same weight of that ingredient. Build a bowl, guess what it weighs, and the closer you get, the rarer your reward.',
    steps: ['Tap an ingredient to kiap it into your bowl.', "Guess the whole bowl's weight in grams.", 'See how close you got. Closer wins rarer rewards.'],
    practice: (left) => (left === 1 ? 'Practice (1 a day)' : `Practice (${String(left)} a day)`),
    real: 'Play for real',
    joinToPlay: 'Join or sign in to play',
    membersOnly: 'Real rounds are for members. Joining is free. Come back to this tab when you are done.',
    playingAs: (name) => `Playing as ${name}`,
    newName: 'New name',
    unclaimed: (reward) => `You won ${reward} today. Claim it before midnight.`,
  },
  challenge: {
    toBeat: (name, offBy) => `${name} was ${offBy} off. Can you beat that?`,
    open: 'A friend challenged you. Show them how it is done.',
  },
  rewards: { heading: 'Rewards', within: (share) => `within ${share}` },
  board: {
    heading: { day: "Today's closest", week: "This week's closest", month: "This month's closest" },
    empty: 'No one on the board yet. Be the first.',
    you: 'You',
    offBy: (grams) => `${grams} off`,
  },
  build: {
    practiceKicker: 'Practice round',
    realKicker: 'Real round',
    title: 'Build your bowl',
    lead: 'Tap to kiap. Tap − to put one back.',
    bowl: (kiaps) => (kiaps === 0 ? 'Your bowl is empty' : kiaps === 1 ? '1 kiap in your bowl' : `${String(kiaps)} kiaps in your bowl`),
    pick: (name, picks) => `Kiap ${name}, ${String(picks)} so far`,
    undo: (name) => `Put one ${name} back`,
    next: 'Done. Guess the weight',
    leave: 'Leave this round',
  },
  guess: {
    title: 'How heavy is it?',
    label: 'Your guess for the whole bowl',
    less: (by) => `${String(by)} grams less`,
    more: (by) => `${String(by)} grams more`,
    submit: 'Lock in my guess',
    sending: 'Weighing…',
    back: 'Back to the bowl',
  },
  reveal: {
    practiceKicker: 'Practice result',
    realKicker: 'Your result',
    spotOn: 'Spot on!',
    title: 'The scale says',
    labels: { guess: 'Your guess', bowl: 'The bowl', offBy: 'Off by', closeness: 'Closeness' },
    won: (reward) => `You won ${reward}!`,
    wouldWin: (reward) => `In a real round, this wins ${reward}.`,
    noReward: (share) => `No reward this time. Get within ${share} to win.`,
    playAgain: 'Practice again',
    playReal: 'Play for real',
    home: 'Back to the start',
  },
  claim: {
    button: 'Claim my reward',
    sending: 'Claiming…',
    done: 'It is in your vouchers. Show it at the counter.',
    vouchers: 'See my vouchers',
    joinToClaim: 'Join or sign in to claim',
    joinNote: 'Claim it today, from this phone. Come back to this tab when you are done.',
    refused: {
      'guess already collected': 'This reward is already in your vouchers.',
      'guess too old': 'Rewards are claimed on the day you play. This one has passed.',
      'no rewards left today': 'You have claimed all your rewards for today.',
      [CRM.campaignEnded]: 'The game rewards have ended.',
      'campaign full': 'All the rewards are gone for now.',
      'over budget': 'All the rewards are gone for now.',
      'campaign not open': 'Rewards are not open right now.',
      'already entered': 'You already have this reward.',
      'no reward': 'This round did not win a reward.',
      'unknown guess': 'This reward can only be claimed from the phone that played it.',
      'not a member': 'Join or sign in first.',
      [CRM.memberErased]: 'Join or sign in first.',
    },
  },
  card: {
    kicker: 'Kiap & Guess',
    line: (bowl) => `off on a ${bowl} bowl`,
    exact: (bowl) => `Spot on: ${bowl}`,
  },
  share: {
    button: 'Challenge friends',
    sending: 'Making your link…',
    title: 'Kiap & Guess',
    text: (offBy, bowl) => `I was only ${offBy} off guessing a ${bowl} mala bowl. Think you can beat me?`,
    textNoGuess: 'Guess the weight of a mala bowl and win rewards. Think you can beat me?',
    copied: 'Link copied. Paste it to your friends.',
    failed: 'Could not make your link. Try again.',
  },
  refused: {
    noPractice: 'That was your last practice round for today. Ready for the real one?',
    noReal: 'You have played your real rounds for today. Come back tomorrow.',
    notMember: 'Real rounds are for members. Join or sign in first.',
    notSetUp: 'The game is not ready yet. Check back soon.',
    generic: 'Something went wrong. Try again.',
    offline: 'No connection. Check your internet and try again.',
    busy: 'Lots of players right now. Try again in a moment.',
  },
};

const zh: PlayStrings = {
  tabTitle: '夹夹猜重量',
  band: '夹夹猜重量',
  loading: '正在准备夹子…',
  notSetUp: '游戏还没准备好，请稍后再来。',
  unknownGroup: '这个游戏链接无效，请向餐厅索取新链接。',
  intro: {
    kicker: '夹。猜。赢。',
    title: '猜猜你的碗多重',
    lead: '每种食材夹一下的重量都是固定的。夹满一碗，猜猜它有多重，猜得越准，奖励越稀有。',
    steps: ['点一下食材，把它夹进碗里。', '以克为单位，猜整碗的重量。', '看看你猜得多准，越准奖励越稀有。'],
    practice: (left) => `练习（每天 ${String(left)} 次）`,
    real: '正式开玩',
    joinToPlay: '加入或登录后开玩',
    membersOnly: '正式回合只限会员。免费加入，完成后回到这个页面。',
    playingAs: (name) => `玩家：${name}`,
    newName: '换个名字',
    unclaimed: (reward) => `你今天赢得了 ${reward}，请在午夜前领取。`,
  },
  challenge: {
    toBeat: (name, offBy) => `${name} 只差 ${offBy}，你能赢过吗？`,
    open: '朋友向你挑战，让他们看看你的厉害。',
  },
  rewards: { heading: '奖励', within: (share) => `误差 ${share} 以内` },
  board: {
    heading: { day: '今日最准', week: '本周最准', month: '本月最准' },
    empty: '排行榜还没有人，快来当第一名。',
    you: '你',
    offBy: (grams) => `差 ${grams}`,
  },
  build: {
    practiceKicker: '练习回合',
    realKicker: '正式回合',
    title: '夹满你的碗',
    lead: '点一下夹一次，点 − 放回一份。',
    bowl: (kiaps) => (kiaps === 0 ? '碗还是空的' : `碗里已夹 ${String(kiaps)} 次`),
    pick: (name, picks) => `夹${name}，已夹 ${String(picks)} 次`,
    undo: (name) => `放回一份${name}`,
    next: '好了，猜重量',
    leave: '离开这一回合',
  },
  guess: {
    title: '它有多重？',
    label: '你猜整碗的重量',
    less: (by) => `减 ${String(by)} 克`,
    more: (by) => `加 ${String(by)} 克`,
    submit: '确定我的答案',
    sending: '称重中…',
    back: '回到碗',
  },
  reveal: {
    practiceKicker: '练习结果',
    realKicker: '你的结果',
    spotOn: '完全正确！',
    title: '秤上显示',
    labels: { guess: '你猜', bowl: '实际', offBy: '相差', closeness: '准确度' },
    won: (reward) => `你赢得了 ${reward}！`,
    wouldWin: (reward) => `如果是正式回合，可赢得 ${reward}。`,
    noReward: (share) => `这次没有奖励。误差在 ${share} 以内才能获奖。`,
    playAgain: '再练习一次',
    playReal: '正式开玩',
    home: '回到开始',
  },
  claim: {
    button: '领取奖励',
    sending: '领取中…',
    done: '已放进你的优惠券，在柜台出示即可。',
    vouchers: '查看我的优惠券',
    joinToClaim: '加入或登录后领取',
    joinNote: '请在今天用这部手机领取。完成后回到这个页面。',
    refused: {
      'guess already collected': '这个奖励已经在你的优惠券里了。',
      'guess too old': '奖励只能在游戏当天领取，这个已经过期。',
      'no rewards left today': '你今天的奖励已经全部领取。',
      [CRM.campaignEnded]: '游戏奖励活动已结束。',
      'campaign full': '奖励暂时已被领完。',
      'over budget': '奖励暂时已被领完。',
      'campaign not open': '现在还不能领取奖励。',
      'already entered': '你已经有这个奖励了。',
      'no reward': '这一回合没有赢得奖励。',
      'unknown guess': '奖励只能用玩游戏的那部手机领取。',
      'not a member': '请先加入或登录。',
      [CRM.memberErased]: '请先加入或登录。',
    },
  },
  card: {
    kicker: '夹夹猜重量',
    line: (bowl) => `一碗 ${bowl}，我只差这么多`,
    exact: (bowl) => `完全正确：${bowl}`,
  },
  share: {
    button: '挑战朋友',
    sending: '正在生成链接…',
    title: '夹夹猜重量',
    text: (offBy, bowl) => `一碗 ${bowl} 的麻辣烫，我只猜差了 ${offBy}。你能赢过我吗？`,
    textNoGuess: '猜猜一碗麻辣烫有多重，赢取奖励。你能赢过我吗？',
    copied: '链接已复制，贴给你的朋友吧。',
    failed: '链接生成失败，请重试。',
  },
  refused: {
    noPractice: '今天的练习次数用完了，准备好正式开玩了吗？',
    noReal: '你今天的正式回合已经玩过了，明天再来。',
    notMember: '正式回合只限会员，请先加入或登录。',
    notSetUp: '游戏还没准备好，请稍后再来。',
    generic: '出了点问题，请重试。',
    offline: '没有网络连接，请检查网络后重试。',
    busy: '现在玩家很多，请稍后再试。',
  },
};

const ms: PlayStrings = {
  tabTitle: 'Kiap & Teka',
  band: 'Kiap & Teka',
  loading: 'Menyediakan penyepit…',
  notSetUp: 'Permainan belum sedia. Sila datang semula nanti.',
  unknownGroup: 'Pautan permainan ini tidak berfungsi. Minta pautan baharu daripada restoran.',
  intro: {
    kicker: 'Kiap. Teka. Menang.',
    title: 'Teka berat mangkuk anda',
    lead: 'Setiap kiap penyepit mengambil berat yang sama bagi bahan itu. Isi mangkuk, teka beratnya, dan lebih tepat tekaan anda, lebih istimewa ganjarannya.',
    steps: ['Ketik bahan untuk kiap ke dalam mangkuk.', 'Teka berat seluruh mangkuk dalam gram.', 'Lihat ketepatan anda. Lebih tepat, ganjaran lebih istimewa.'],
    practice: (left) => `Latihan (${String(left)} sehari)`,
    real: 'Main sebenar',
    joinToPlay: 'Sertai atau log masuk untuk main',
    membersOnly: 'Pusingan sebenar untuk ahli. Percuma untuk sertai. Kembali ke tab ini selepas selesai.',
    playingAs: (name) => `Bermain sebagai ${name}`,
    newName: 'Nama baharu',
    unclaimed: (reward) => `Anda menang ${reward} hari ini. Tuntut sebelum tengah malam.`,
  },
  challenge: {
    toBeat: (name, offBy) => `${name} tersasar ${offBy}. Boleh anda kalahkan?`,
    open: 'Kawan anda mencabar anda. Tunjukkan kehebatan anda.',
  },
  rewards: { heading: 'Ganjaran', within: (share) => `dalam ${share}` },
  board: {
    heading: { day: 'Paling tepat hari ini', week: 'Paling tepat minggu ini', month: 'Paling tepat bulan ini' },
    empty: 'Belum ada sesiapa. Jadilah yang pertama.',
    you: 'Anda',
    offBy: (grams) => `tersasar ${grams}`,
  },
  build: {
    practiceKicker: 'Pusingan latihan',
    realKicker: 'Pusingan sebenar',
    title: 'Isi mangkuk anda',
    lead: 'Ketik untuk kiap. Ketik − untuk letak semula satu.',
    bowl: (kiaps) => (kiaps === 0 ? 'Mangkuk anda kosong' : `${String(kiaps)} kiap dalam mangkuk`),
    pick: (name, picks) => `Kiap ${name}, ${String(picks)} setakat ini`,
    undo: (name) => `Letak semula satu ${name}`,
    next: 'Siap. Teka beratnya',
    leave: 'Tinggalkan pusingan ini',
  },
  guess: {
    title: 'Berapa beratnya?',
    label: 'Tekaan anda untuk seluruh mangkuk',
    less: (by) => `Kurang ${String(by)} gram`,
    more: (by) => `Tambah ${String(by)} gram`,
    submit: 'Kunci tekaan saya',
    sending: 'Menimbang…',
    back: 'Kembali ke mangkuk',
  },
  reveal: {
    practiceKicker: 'Keputusan latihan',
    realKicker: 'Keputusan anda',
    spotOn: 'Tepat sekali!',
    title: 'Penimbang menunjukkan',
    labels: { guess: 'Tekaan anda', bowl: 'Mangkuk', offBy: 'Tersasar', closeness: 'Ketepatan' },
    won: (reward) => `Anda menang ${reward}!`,
    wouldWin: (reward) => `Dalam pusingan sebenar, ini menang ${reward}.`,
    noReward: (share) => `Tiada ganjaran kali ini. Teka dalam ${share} untuk menang.`,
    playAgain: 'Latihan lagi',
    playReal: 'Main sebenar',
    home: 'Kembali ke permulaan',
  },
  claim: {
    button: 'Tuntut ganjaran',
    sending: 'Menuntut…',
    done: 'Sudah masuk ke baucar anda. Tunjukkan di kaunter.',
    vouchers: 'Lihat baucar saya',
    joinToClaim: 'Sertai atau log masuk untuk tuntut',
    joinNote: 'Tuntut hari ini, dari telefon ini. Kembali ke tab ini selepas selesai.',
    refused: {
      'guess already collected': 'Ganjaran ini sudah ada dalam baucar anda.',
      'guess too old': 'Ganjaran dituntut pada hari anda bermain. Yang ini sudah lepas.',
      'no rewards left today': 'Anda sudah menuntut semua ganjaran hari ini.',
      [CRM.campaignEnded]: 'Ganjaran permainan sudah tamat.',
      'campaign full': 'Ganjaran sudah habis buat masa ini.',
      'over budget': 'Ganjaran sudah habis buat masa ini.',
      'campaign not open': 'Ganjaran belum dibuka sekarang.',
      'already entered': 'Anda sudah ada ganjaran ini.',
      'no reward': 'Pusingan ini tidak memenangi ganjaran.',
      'unknown guess': 'Ganjaran ini hanya boleh dituntut dari telefon yang bermain.',
      'not a member': 'Sertai atau log masuk dahulu.',
      [CRM.memberErased]: 'Sertai atau log masuk dahulu.',
    },
  },
  card: {
    kicker: 'Kiap & Teka',
    line: (bowl) => `tersasar untuk mangkuk ${bowl}`,
    exact: (bowl) => `Tepat sekali: ${bowl}`,
  },
  share: {
    button: 'Cabar kawan',
    sending: 'Membuat pautan…',
    title: 'Kiap & Teka',
    text: (offBy, bowl) => `Saya cuma tersasar ${offBy} meneka mangkuk mala ${bowl}. Boleh kalahkan saya?`,
    textNoGuess: 'Teka berat mangkuk mala dan menang ganjaran. Boleh kalahkan saya?',
    copied: 'Pautan disalin. Tampal kepada kawan anda.',
    failed: 'Tidak dapat membuat pautan. Cuba lagi.',
  },
  refused: {
    noPractice: 'Itu pusingan latihan terakhir hari ini. Sedia untuk yang sebenar?',
    noReal: 'Anda sudah main pusingan sebenar hari ini. Datang semula esok.',
    notMember: 'Pusingan sebenar untuk ahli. Sertai atau log masuk dahulu.',
    notSetUp: 'Permainan belum sedia. Sila datang semula nanti.',
    generic: 'Ada masalah. Cuba lagi.',
    offline: 'Tiada sambungan. Periksa internet anda dan cuba lagi.',
    busy: 'Ramai pemain sekarang. Cuba lagi sebentar.',
  },
};

export const t: PlayStrings = byLocale({ en, zh, ms });
