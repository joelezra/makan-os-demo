import { byLocale } from '@makan/command-center/kit';

type LeaveStatus = 'asked' | 'granted' | 'declined';

/** Every word roster's pages show, one object per locale of the same type. */
export interface RosterStrings {
  readonly app: {
    readonly title: string;
    readonly signInLead: string;
    readonly phone: string;
    readonly phoneHint: (example: string) => string;
    readonly phoneInvalid: (example: string) => string;
    readonly pin: string;
    readonly pinInvalid: string;
    readonly signIn: string;
    readonly signingIn: string;
    readonly notFound: string;
    readonly locked: string;
    readonly signInFailed: string;
    readonly hello: (name: string) => string;
    readonly helloLead: string;
    readonly signOut: string;
    readonly ended: string;
    readonly loadFailed: string;
    readonly now: string;
    readonly clockedInSince: (time: string) => string;
    readonly notClockedIn: string;
    readonly nextShift: (day: string, from: string, to: string) => string;
    readonly clockIn: string;
    readonly clockOut: string;
    readonly locating: string;
    readonly clockedIn: (time: string) => string;
    readonly late: (minutes: number) => string;
    readonly away: string;
    readonly noReading: string;
    readonly clockedOut: (time: string) => string;
    readonly clockFailed: string;
    readonly shifts: string;
    readonly earnings: string;
    readonly noEarnings: string;
    readonly noShifts: string;
    readonly day: string;
    readonly time: string;
    readonly role: string;
    readonly timeRange: (from: string, to: string) => string;
    readonly changed: string;
    readonly leave: string;
    readonly leaveLead: string;
    readonly leaveKind: string;
    readonly firstDate: string;
    readonly lastDate: string;
    readonly note: string;
    readonly optional: string;
    readonly askLeave: string;
    readonly asking: string;
    readonly leaveAsked: string;
    readonly dateMissing: string;
    readonly daysOutOfOrder: string;
    readonly tooManyDays: (most: number) => string;
    readonly leaveFailed: string;
    readonly yourLeave: string;
    readonly leaveRange: (first: string, last: string) => string;
    readonly leaveStatuses: Readonly<Record<LeaveStatus, string>>;
  };
  readonly swaps: {
    readonly title: string;
    readonly lead: string;
    readonly shift: string;
    readonly colleague: string;
    readonly noColleagues: string;
    readonly offer: string;
    readonly sending: string;
    readonly offered: (name: string) => string;
    readonly failed: string;
    readonly answered: string;
    readonly aColleague: string;
    readonly yours: string;
    readonly waitingOn: (name: string) => string;
    readonly takenBy: (name: string) => string;
    readonly takeBack: string;
    readonly toYou: string;
    readonly from: (name: string) => string;
    readonly take: string;
    readonly decline: string;
    readonly youTook: string;
  };
}

const en: RosterStrings = {
  app: {
    title: 'Staff app',
    signInLead: 'Sign in with the phone number and PIN you signed up with.',
    phone: 'Phone number',
    phoneHint: (example) => `Like ${example}.`,
    phoneInvalid: (example) => `That is not a phone number. Type it like ${example}.`,
    pin: 'PIN',
    pinInvalid: 'Six digits, please.',
    signIn: 'Sign in',
    signingIn: 'Signing in…',
    notFound: 'That phone number and PIN do not sign in. Check your PIN; if you signed up just now, your manager may not have approved you yet.',
    locked: 'Too many wrong PINs. Ask your manager to unlock your sign-in.',
    signInFailed: 'Could not sign you in. Please try again.',
    hello: (name) => `Hi, ${name}`,
    helloLead: 'Your shifts and your time at work.',
    signOut: 'Sign out',
    ended: 'Your sign-in has ended. Ask your manager if this is a mistake.',
    loadFailed: 'Could not load your shifts. Please try again.',
    now: 'Now',
    clockedInSince: (time) => `You clocked in at ${time}.`,
    notClockedIn: 'You are not clocked in.',
    nextShift: (day, from, to) => `Your next shift is ${day}, ${from} to ${to}.`,
    clockIn: 'Clock in',
    clockOut: 'Clock out',
    locating: 'Finding your location…',
    clockedIn: (time) => `Clocked in at ${time}.`,
    late: (minutes) => `That is ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'} after your shift started.`,
    away: 'Your phone was not at the outlet. Your manager sees this.',
    noReading: 'Your phone gave no location. Your manager sees this.',
    clockedOut: (time) => `Clocked out at ${time}.`,
    clockFailed: 'That did not go through. Please try again.',
    shifts: 'Your shifts',
    earnings: 'What you have earned',
    noEarnings: 'Nothing earned yet.',
    noShifts: 'No shifts are published for you yet.',
    day: 'Day',
    time: 'Time',
    role: 'Role',
    timeRange: (from, to) => `${from} to ${to}`,
    changed: 'Changed by your manager',
    leave: 'Leave',
    leaveLead: 'Ask for days off. Your manager grants or declines them.',
    leaveKind: 'Kind of leave',
    firstDate: 'First day',
    lastDate: 'Last day',
    note: 'Note for your manager',
    optional: 'optional',
    askLeave: 'Ask for leave',
    asking: 'Sending…',
    leaveAsked: 'Sent. Your manager will decide.',
    dateMissing: 'Pick a day.',
    daysOutOfOrder: 'The last day is before the first day.',
    tooManyDays: (most) => `At most ${String(most)} days at a time.`,
    leaveFailed: 'Could not send it. Please try again.',
    yourLeave: 'Your requests',
    leaveRange: (first, last) => (first === last ? first : `${first} to ${last}`),
    leaveStatuses: { asked: 'Waiting', granted: 'Granted', declined: 'Declined' },
  },
  swaps: {
    title: 'Swap a shift',
    lead: 'Offer one of your shifts to a colleague at your outlet. Once they take it, your manager approves the swap.',
    shift: 'Shift',
    colleague: 'Colleague',
    noColleagues: 'No colleague at your outlet to offer it to yet.',
    offer: 'Offer shift',
    sending: 'Sending…',
    offered: (name) => `Offered to ${name}. They can take it or decline it.`,
    failed: 'That did not go through. Please try again.',
    answered: 'This offer was already answered.',
    aColleague: 'A colleague',
    yours: 'Shifts you offered',
    waitingOn: (name) => `Waiting on ${name}`,
    takenBy: (name) => `${name} took it. Waiting on your manager.`,
    takeBack: 'Take back',
    toYou: 'Shifts offered to you',
    from: (name) => `From ${name}`,
    take: 'Take it',
    decline: 'Decline',
    youTook: 'You took it. Waiting on your manager.',
  },
};

const zh: RosterStrings = {
  app: {
    title: '员工应用',
    signInLead: '用你注册时的电话号码和 PIN 登录。',
    phone: '电话号码',
    phoneHint: (example) => `例如 ${example}。`,
    phoneInvalid: (example) => `这不是电话号码。请像 ${example} 这样输入。`,
    pin: 'PIN',
    pinInvalid: '请输入六位数字。',
    signIn: '登录',
    signingIn: '正在登录…',
    notFound: '这个电话号码和 PIN 无法登录。请检查 PIN；如果你刚注册，经理可能还没批准你。',
    locked: 'PIN 错误次数过多。请经理为你解锁登录。',
    signInFailed: '无法登录。请再试一次。',
    hello: (name) => `你好，${name}`,
    helloLead: '你的班次和上班时间。',
    signOut: '退出登录',
    ended: '你的登录已结束。如果有误，请询问经理。',
    loadFailed: '无法载入你的班次。请再试一次。',
    now: '现在',
    clockedInSince: (time) => `你在 ${time} 打卡上班。`,
    notClockedIn: '你还没有打卡上班。',
    nextShift: (day, from, to) => `你的下一个班次：${day}，${from} 至 ${to}。`,
    clockIn: '打卡上班',
    clockOut: '打卡下班',
    locating: '正在获取你的位置…',
    clockedIn: (time) => `已在 ${time} 打卡上班。`,
    late: (minutes) => `比班次开始晚了 ${String(minutes)} 分钟。`,
    away: '你的手机不在门店范围内。经理会看到这一点。',
    noReading: '你的手机没有提供位置。经理会看到这一点。',
    clockedOut: (time) => `已在 ${time} 打卡下班。`,
    clockFailed: '操作未完成。请再试一次。',
    shifts: '你的班次',
    earnings: '你的收入',
    noEarnings: '尚无收入。',
    noShifts: '还没有为你发布班次。',
    day: '日期',
    time: '时间',
    role: '岗位',
    timeRange: (from, to) => `${from} 至 ${to}`,
    changed: '经理已更改',
    leave: '请假',
    leaveLead: '申请休假。经理会批准或拒绝。',
    leaveKind: '假期类型',
    firstDate: '第一天',
    lastDate: '最后一天',
    note: '给经理的备注',
    optional: '选填',
    askLeave: '申请请假',
    asking: '正在发送…',
    leaveAsked: '已发送。经理会作出决定。',
    dateMissing: '请选择日期。',
    daysOutOfOrder: '最后一天早于第一天。',
    tooManyDays: (most) => `每次最多 ${String(most)} 天。`,
    leaveFailed: '无法发送。请再试一次。',
    yourLeave: '你的申请',
    leaveRange: (first, last) => (first === last ? first : `${first} 至 ${last}`),
    leaveStatuses: { asked: '等待中', granted: '已批准', declined: '已拒绝' },
  },
  swaps: {
    title: '换班',
    lead: '把你的一个班次让给同一分店的同事。同事接受后，由经理批准换班。',
    shift: '班次',
    colleague: '同事',
    noColleagues: '你的分店还没有可以换班的同事。',
    offer: '提出换班',
    sending: '发送中…',
    offered: (name) => `已提给 ${name}。对方可以接受或拒绝。`,
    failed: '操作未完成。请再试一次。',
    answered: '这个换班已经有人回复了。',
    aColleague: '一位同事',
    yours: '你提出的换班',
    waitingOn: (name) => `等待 ${name} 回复`,
    takenBy: (name) => `${name} 已接受，等待经理批准。`,
    takeBack: '撤回',
    toYou: '同事提给你的班次',
    from: (name) => `来自 ${name}`,
    take: '接受',
    decline: '拒绝',
    youTook: '你已接受，等待经理批准。',
  },
};

const ms: RosterStrings = {
  app: {
    title: 'Aplikasi staf',
    signInLead: 'Log masuk dengan nombor telefon dan PIN yang anda gunakan semasa mendaftar.',
    phone: 'Nombor telefon',
    phoneHint: (example) => `Seperti ${example}.`,
    phoneInvalid: (example) => `Itu bukan nombor telefon. Taip seperti ${example}.`,
    pin: 'PIN',
    pinInvalid: 'Enam digit, sila.',
    signIn: 'Log masuk',
    signingIn: 'Log masuk…',
    notFound: 'Nombor telefon dan PIN itu tidak dapat log masuk. Semak PIN anda; jika anda baru mendaftar, pengurus anda mungkin belum meluluskan anda.',
    locked: 'Terlalu banyak PIN salah. Minta pengurus anda membuka kunci log masuk anda.',
    signInFailed: 'Tidak dapat log masuk. Sila cuba lagi.',
    hello: (name) => `Hai, ${name}`,
    helloLead: 'Syif dan masa kerja anda.',
    signOut: 'Log keluar',
    ended: 'Log masuk anda telah tamat. Tanya pengurus anda jika ini satu kesilapan.',
    loadFailed: 'Tidak dapat memuatkan syif anda. Sila cuba lagi.',
    now: 'Sekarang',
    clockedInSince: (time) => `Anda masuk kerja pada ${time}.`,
    notClockedIn: 'Anda belum masuk kerja.',
    nextShift: (day, from, to) => `Syif anda seterusnya ialah ${day}, ${from} hingga ${to}.`,
    clockIn: 'Masuk kerja',
    clockOut: 'Keluar kerja',
    locating: 'Mencari lokasi anda…',
    clockedIn: (time) => `Masuk kerja pada ${time}.`,
    late: (minutes) => `Itu ${String(minutes)} minit selepas syif anda bermula.`,
    away: 'Telefon anda tidak berada di restoran. Pengurus anda dapat melihatnya.',
    noReading: 'Telefon anda tidak memberi lokasi. Pengurus anda dapat melihatnya.',
    clockedOut: (time) => `Keluar kerja pada ${time}.`,
    clockFailed: 'Tindakan itu tidak berjaya. Sila cuba lagi.',
    shifts: 'Syif anda',
    earnings: 'Pendapatan anda',
    noEarnings: 'Belum ada pendapatan.',
    noShifts: 'Belum ada syif diterbitkan untuk anda.',
    day: 'Hari',
    time: 'Masa',
    role: 'Peranan',
    timeRange: (from, to) => `${from} hingga ${to}`,
    changed: 'Diubah oleh pengurus anda',
    leave: 'Cuti',
    leaveLead: 'Mohon cuti. Pengurus anda meluluskan atau menolaknya.',
    leaveKind: 'Jenis cuti',
    firstDate: 'Hari pertama',
    lastDate: 'Hari terakhir',
    note: 'Nota untuk pengurus anda',
    optional: 'pilihan',
    askLeave: 'Mohon cuti',
    asking: 'Menghantar…',
    leaveAsked: 'Dihantar. Pengurus anda akan membuat keputusan.',
    dateMissing: 'Pilih satu hari.',
    daysOutOfOrder: 'Hari terakhir sebelum hari pertama.',
    tooManyDays: (most) => `Paling banyak ${String(most)} hari sekali gus.`,
    leaveFailed: 'Tidak dapat menghantar. Sila cuba lagi.',
    yourLeave: 'Permohonan anda',
    leaveRange: (first, last) => (first === last ? first : `${first} hingga ${last}`),
    leaveStatuses: { asked: 'Menunggu', granted: 'Diluluskan', declined: 'Ditolak' },
  },
  swaps: {
    title: 'Tukar syif',
    lead: 'Tawarkan satu syif anda kepada rakan sekerja di outlet anda. Selepas mereka menerimanya, pengurus anda meluluskan pertukaran itu.',
    shift: 'Syif',
    colleague: 'Rakan sekerja',
    noColleagues: 'Belum ada rakan sekerja di outlet anda untuk ditawarkan.',
    offer: 'Tawarkan syif',
    sending: 'Menghantar…',
    offered: (name) => `Ditawarkan kepada ${name}. Mereka boleh menerima atau menolaknya.`,
    failed: 'Tindakan itu tidak berjaya. Sila cuba lagi.',
    answered: 'Tawaran ini sudah dijawab.',
    aColleague: 'Seorang rakan sekerja',
    yours: 'Syif yang anda tawarkan',
    waitingOn: (name) => `Menunggu ${name}`,
    takenBy: (name) => `${name} telah menerimanya. Menunggu pengurus anda.`,
    takeBack: 'Tarik balik',
    toYou: 'Syif yang ditawarkan kepada anda',
    from: (name) => `Daripada ${name}`,
    take: 'Terima',
    decline: 'Tolak',
    youTook: 'Anda telah menerimanya. Menunggu pengurus anda.',
  },
};

export const t: RosterStrings = byLocale({ en, zh, ms });
