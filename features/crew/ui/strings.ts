import { byLocale } from '@makan/command-center/kit';
import type { CrewStatus } from '../domain/values.ts';

/** Every word crew's pages show, one object per locale of the same type. */
export interface CrewStrings {
  readonly members: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly noOutlets: string;
    readonly waiting: string;
    readonly noneWaiting: string;
    readonly working: string;
    readonly noneWorking: string;
    readonly left: string;
    readonly name: string;
    readonly phone: string;
    readonly outlet: string;
    readonly signedUp: string;
    readonly status: string;
    readonly unnamed: string;
    readonly statuses: Readonly<Record<CrewStatus, string>>;
    readonly admit: string;
    readonly askAdmit: (name: string) => string;
    readonly admitted: (name: string) => string;
    readonly decline: string;
    readonly askDecline: (name: string) => string;
    readonly declined: (name: string) => string;
    readonly end: string;
    readonly askEnd: (name: string) => string;
    readonly ended: (name: string) => string;
    readonly unlock: string;
    readonly askUnlock: (name: string) => string;
    readonly unlocked: (name: string) => string;
    readonly notLocked: (name: string) => string;
    readonly keep: string;
    readonly saving: string;
    readonly actFailed: string;
  };
  readonly links: {
    readonly title: string;
    readonly lead: string;
    readonly outlet: string;
    readonly days: string;
    readonly daysHint: (least: number, most: number) => string;
    readonly daysInvalid: (least: number, most: number) => string;
    readonly make: string;
    readonly making: string;
    readonly made: string;
    readonly pin: string;
    readonly copy: string;
    readonly copied: string;
    readonly copyFailed: string;
    readonly open: string;
    readonly none: string;
    readonly openUntil: (when: string) => string;
    readonly lockedNote: string;
    readonly close: string;
    readonly askClose: string;
    readonly closed: string;
    readonly makeFailed: string;
  };
  readonly join: {
    readonly title: string;
    readonly lead: string;
    readonly noLink: string;
    readonly signUpPin: string;
    readonly signUpPinHint: string;
    readonly phone: string;
    readonly phoneHint: (example: string) => string;
    readonly phoneInvalid: (example: string) => string;
    readonly name: string;
    readonly nameEmpty: string;
    readonly pin: string;
    readonly pinHint: string;
    readonly pinAgain: string;
    readonly pinInvalid: string;
    readonly pinsDiffer: string;
    readonly submit: string;
    readonly submitting: string;
    readonly linkClosed: string;
    readonly wrongPin: string;
    readonly pinLocked: string;
    readonly phoneTaken: string;
    readonly failed: string;
    readonly doneTitle: string;
    readonly doneLead: string;
  };
}

const en: CrewStrings = {
  members: {
    title: 'Crew',
    lead: 'Approve new crew, see who works at each outlet, and end anyone who has left.',
    loadFailed: 'Could not load the crew. Please try again.',
    noOutlets: 'You manage no outlet yet, so you have no crew here.',
    waiting: 'Waiting for your approval',
    noneWaiting: 'Nobody is waiting for approval.',
    working: 'Working',
    noneWorking: 'No crew yet. Make a sign-up link below and send it to them.',
    left: 'Left or declined',
    name: 'Name',
    phone: 'Phone',
    outlet: 'Outlet',
    signedUp: 'Signed up',
    status: 'Status',
    unnamed: 'No name',
    statuses: { pending: 'Waiting', admitted: 'Working', declined: 'Declined', ended: 'Left' },
    admit: 'Approve',
    askAdmit: (name) => `Approve ${name}? They can then sign in to the staff app.`,
    admitted: (name) => `${name} is approved and can sign in.`,
    decline: 'Decline',
    askDecline: (name) => `Decline ${name}? Their phone number and name are erased.`,
    declined: (name) => `${name} was declined.`,
    end: 'End',
    askEnd: (name) => `End ${name}? Their sign-in and staff credit QR stop working at once.`,
    ended: (name) => `${name} was ended and can no longer sign in.`,
    unlock: 'Unlock',
    askUnlock: (name) => `Unlock ${name}? They can try their PIN again.`,
    unlocked: (name) => `${name} is unlocked and can sign in with their PIN.`,
    notLocked: (name) => `${name}'s sign-in was not locked, so their PIN already works.`,
    keep: 'Keep',
    saving: 'Saving…',
    actFailed: 'That did not go through. Please try again.',
  },
  links: {
    title: 'Sign-up links',
    lead: 'Send a link and its PIN to a new crew member. They sign up on their phone, then wait for your approval.',
    outlet: 'Outlet',
    days: 'Open for how many days',
    daysHint: (least, most) => `From ${String(least)} to ${String(most)} days.`,
    daysInvalid: (least, most) => `A whole number of days from ${String(least)} to ${String(most)}.`,
    make: 'Make a sign-up link',
    making: 'Making…',
    made: 'Send this link and PIN to the new crew member. The PIN shows only now.',
    pin: 'PIN',
    copy: 'Copy link',
    copied: 'Link copied',
    copyFailed: 'Could not copy. Select the link and copy it.',
    open: 'Open links',
    none: 'No sign-up link is open.',
    openUntil: (when) => `Open until ${when}`,
    lockedNote: 'Locked after wrong PINs',
    close: 'Close',
    askClose: 'Close this link? Nobody can sign up through it again.',
    closed: 'The link is closed.',
    makeFailed: 'Could not make the link. Please try again.',
  },
  join: {
    title: 'Join the crew',
    lead: 'Sign up for the staff app. Your manager approves you before you can sign in.',
    noLink: 'This page needs the link your manager sent you. Open it from their message.',
    signUpPin: 'PIN from your manager',
    signUpPinHint: 'They sent it with the link.',
    phone: 'Your phone number',
    phoneHint: (example) => `Like ${example}.`,
    phoneInvalid: (example) => `That is not a phone number. Type it like ${example}.`,
    name: 'Your name',
    nameEmpty: 'Type your name.',
    pin: 'Choose your own PIN',
    pinHint: 'Six digits. You sign in to the staff app with it.',
    pinAgain: 'Type your PIN again',
    pinInvalid: 'Six digits, please.',
    pinsDiffer: 'The two PINs are not the same.',
    submit: 'Sign up',
    submitting: 'Signing up…',
    linkClosed: 'This link is closed. Ask your manager for a new one.',
    wrongPin: 'That is not the PIN your manager sent.',
    pinLocked: 'Too many wrong PINs. Ask your manager for a new link.',
    phoneTaken: 'This phone number has signed up already.',
    failed: 'Could not sign you up. Please try again.',
    doneTitle: 'You are signed up',
    doneLead: 'Your manager needs to approve you. Then sign in to the staff app with your phone number and your PIN.',
  },
};

const zh: CrewStrings = {
  members: {
    title: '员工',
    lead: '批准新员工，查看各门店的员工，并结束已离职的员工。',
    loadFailed: '无法载入员工。请再试一次。',
    noOutlets: '你还没有管理任何门店，所以这里没有员工。',
    waiting: '等待你批准',
    noneWaiting: '没有人在等待批准。',
    working: '在职',
    noneWorking: '还没有员工。在下面制作注册链接并发给他们。',
    left: '已离职或已拒绝',
    name: '姓名',
    phone: '电话',
    outlet: '门店',
    signedUp: '注册时间',
    status: '状态',
    unnamed: '无姓名',
    statuses: { pending: '等待中', admitted: '在职', declined: '已拒绝', ended: '已离职' },
    admit: '批准',
    askAdmit: (name) => `批准 ${name}？批准后他们可以登录员工应用。`,
    admitted: (name) => `${name} 已批准，可以登录。`,
    decline: '拒绝',
    askDecline: (name) => `拒绝 ${name}？他们的电话号码和姓名会被删除。`,
    declined: (name) => `已拒绝 ${name}。`,
    end: '结束',
    askEnd: (name) => `结束 ${name}？他们的登录和员工餐补二维码会立即失效。`,
    ended: (name) => `${name} 已结束，无法再登录。`,
    unlock: '解锁',
    askUnlock: (name) => `解锁 ${name}？他们可以再次输入 PIN。`,
    unlocked: (name) => `${name} 已解锁，可以用 PIN 登录。`,
    notLocked: (name) => `${name} 的登录没有被锁定，PIN 可以直接使用。`,
    keep: '保留',
    saving: '正在保存…',
    actFailed: '操作未完成。请再试一次。',
  },
  links: {
    title: '注册链接',
    lead: '把链接和 PIN 发给新员工。他们用手机注册，然后等待你批准。',
    outlet: '门店',
    days: '开放几天',
    daysHint: (least, most) => `${String(least)} 到 ${String(most)} 天。`,
    daysInvalid: (least, most) => `请输入 ${String(least)} 到 ${String(most)} 之间的整数天数。`,
    make: '制作注册链接',
    making: '正在制作…',
    made: '把这个链接和 PIN 发给新员工。PIN 只显示这一次。',
    pin: 'PIN',
    copy: '复制链接',
    copied: '链接已复制',
    copyFailed: '无法复制。请选中链接后复制。',
    open: '开放中的链接',
    none: '没有开放中的注册链接。',
    openUntil: (when) => `开放至 ${when}`,
    lockedNote: 'PIN 错误次数过多，已锁定',
    close: '关闭',
    askClose: '关闭这个链接？之后没有人可以通过它注册。',
    closed: '链接已关闭。',
    makeFailed: '无法制作链接。请再试一次。',
  },
  join: {
    title: '加入团队',
    lead: '注册员工应用。经理批准后你才能登录。',
    noLink: '这个页面需要经理发给你的链接。请从他们的消息中打开。',
    signUpPin: '经理给你的 PIN',
    signUpPinHint: '和链接一起发给你的。',
    phone: '你的电话号码',
    phoneHint: (example) => `例如 ${example}。`,
    phoneInvalid: (example) => `这不是电话号码。请像 ${example} 这样输入。`,
    name: '你的姓名',
    nameEmpty: '请输入你的姓名。',
    pin: '设定你自己的 PIN',
    pinHint: '六位数字。你用它登录员工应用。',
    pinAgain: '再输入一次 PIN',
    pinInvalid: '请输入六位数字。',
    pinsDiffer: '两次输入的 PIN 不一样。',
    submit: '注册',
    submitting: '正在注册…',
    linkClosed: '这个链接已关闭。请向经理要新的链接。',
    wrongPin: '这不是经理发给你的 PIN。',
    pinLocked: 'PIN 错误次数过多。请向经理要新的链接。',
    phoneTaken: '这个电话号码已经注册过了。',
    failed: '无法完成注册。请再试一次。',
    doneTitle: '注册完成',
    doneLead: '经理需要批准你。之后用你的电话号码和 PIN 登录员工应用。',
  },
};

const ms: CrewStrings = {
  members: {
    title: 'Krew',
    lead: 'Luluskan krew baharu, lihat siapa bekerja di setiap restoran, dan tamatkan sesiapa yang sudah berhenti.',
    loadFailed: 'Tidak dapat memuatkan krew. Sila cuba lagi.',
    noOutlets: 'Anda belum mengurus mana-mana restoran, jadi tiada krew di sini.',
    waiting: 'Menunggu kelulusan anda',
    noneWaiting: 'Tiada sesiapa menunggu kelulusan.',
    working: 'Bekerja',
    noneWorking: 'Belum ada krew. Buat pautan daftar di bawah dan hantar kepada mereka.',
    left: 'Berhenti atau ditolak',
    name: 'Nama',
    phone: 'Telefon',
    outlet: 'Restoran',
    signedUp: 'Mendaftar',
    status: 'Status',
    unnamed: 'Tiada nama',
    statuses: { pending: 'Menunggu', admitted: 'Bekerja', declined: 'Ditolak', ended: 'Berhenti' },
    admit: 'Luluskan',
    askAdmit: (name) => `Luluskan ${name}? Mereka boleh log masuk ke aplikasi staf.`,
    admitted: (name) => `${name} diluluskan dan boleh log masuk.`,
    decline: 'Tolak',
    askDecline: (name) => `Tolak ${name}? Nombor telefon dan nama mereka akan dipadam.`,
    declined: (name) => `${name} telah ditolak.`,
    end: 'Tamatkan',
    askEnd: (name) => `Tamatkan ${name}? Log masuk dan kod QR kredit staf mereka berhenti serta-merta.`,
    ended: (name) => `${name} telah ditamatkan dan tidak boleh log masuk lagi.`,
    unlock: 'Buka kunci',
    askUnlock: (name) => `Buka kunci ${name}? Mereka boleh cuba PIN sekali lagi.`,
    unlocked: (name) => `${name} telah dibuka kunci dan boleh log masuk dengan PIN.`,
    notLocked: (name) => `Log masuk ${name} tidak dikunci, jadi PIN mereka sudah boleh digunakan.`,
    keep: 'Kekalkan',
    saving: 'Menyimpan…',
    actFailed: 'Tindakan itu tidak berjaya. Sila cuba lagi.',
  },
  links: {
    title: 'Pautan daftar',
    lead: 'Hantar pautan dan PIN kepada krew baharu. Mereka mendaftar di telefon, kemudian menunggu kelulusan anda.',
    outlet: 'Restoran',
    days: 'Dibuka berapa hari',
    daysHint: (least, most) => `Dari ${String(least)} hingga ${String(most)} hari.`,
    daysInvalid: (least, most) => `Nombor bulat hari dari ${String(least)} hingga ${String(most)}.`,
    make: 'Buat pautan daftar',
    making: 'Membuat…',
    made: 'Hantar pautan dan PIN ini kepada krew baharu. PIN hanya dipaparkan sekarang.',
    pin: 'PIN',
    copy: 'Salin pautan',
    copied: 'Pautan disalin',
    copyFailed: 'Tidak dapat menyalin. Pilih pautan dan salin.',
    open: 'Pautan dibuka',
    none: 'Tiada pautan daftar yang dibuka.',
    openUntil: (when) => `Dibuka hingga ${when}`,
    lockedNote: 'Dikunci selepas PIN salah',
    close: 'Tutup',
    askClose: 'Tutup pautan ini? Tiada sesiapa boleh mendaftar melaluinya lagi.',
    closed: 'Pautan ditutup.',
    makeFailed: 'Tidak dapat membuat pautan. Sila cuba lagi.',
  },
  join: {
    title: 'Sertai krew',
    lead: 'Daftar untuk aplikasi staf. Pengurus anda meluluskan anda sebelum anda boleh log masuk.',
    noLink: 'Halaman ini memerlukan pautan yang dihantar oleh pengurus anda. Buka dari mesej mereka.',
    signUpPin: 'PIN daripada pengurus anda',
    signUpPinHint: 'Dihantar bersama pautan.',
    phone: 'Nombor telefon anda',
    phoneHint: (example) => `Seperti ${example}.`,
    phoneInvalid: (example) => `Itu bukan nombor telefon. Taip seperti ${example}.`,
    name: 'Nama anda',
    nameEmpty: 'Taip nama anda.',
    pin: 'Pilih PIN anda sendiri',
    pinHint: 'Enam digit. Anda log masuk ke aplikasi staf dengannya.',
    pinAgain: 'Taip PIN anda sekali lagi',
    pinInvalid: 'Enam digit, sila.',
    pinsDiffer: 'Kedua-dua PIN tidak sama.',
    submit: 'Daftar',
    submitting: 'Mendaftar…',
    linkClosed: 'Pautan ini sudah ditutup. Minta pautan baharu daripada pengurus anda.',
    wrongPin: 'Itu bukan PIN yang dihantar oleh pengurus anda.',
    pinLocked: 'Terlalu banyak PIN salah. Minta pautan baharu daripada pengurus anda.',
    phoneTaken: 'Nombor telefon ini sudah mendaftar.',
    failed: 'Tidak dapat mendaftarkan anda. Sila cuba lagi.',
    doneTitle: 'Anda sudah mendaftar',
    doneLead: 'Pengurus anda perlu meluluskan anda. Kemudian log masuk ke aplikasi staf dengan nombor telefon dan PIN anda.',
  },
};

export const t: CrewStrings = byLocale({ en, zh, ms });
