import { byLocale } from '@makan/command-center/kit/site';

/** Every word the ordering site's order page shows, one object per locale of the same type. Amounts and times arrive formatted by the market (E09). */
export interface OrderingSiteStrings {
  readonly start: {
    readonly kicker: string;
    readonly title: string;
    readonly lead: string;
    readonly outlet: string;
    readonly outletNumbered: (n: number) => string;
    readonly readyBy: string;
    readonly pickupAt: string;
    readonly asap: string;
    readonly full: string;
    readonly name: string;
    readonly namePlaceholder: string;
    readonly tray: (per50g: string, minimumGrams: number) => string;
    readonly begin: string;
    readonly closed: string;
    readonly noSlots: string;
  };
  readonly base: {
    readonly step: (ready: string) => string;
    readonly title: string;
    readonly lead: string;
    readonly fixed: (amount: string) => string;
    readonly perFifty: (per50g: string) => string;
    readonly spiceTitle: string;
    readonly upToEach: (n: number) => string;
    readonly upTo: (n: number) => string;
    readonly pickOne: string;
    readonly free: string;
    readonly plus: (amount: string) => string;
    readonly times: (name: string, n: number) => string;
    readonly chillies: (n: number) => string;
    readonly next: string;
    readonly pickFirst: string;
    readonly back: string;
  };
  readonly tray: {
    readonly step: (base: string, spice: string) => string;
    readonly title: string;
    readonly notSpicy: string;
    readonly spice: (name: string) => string;
    readonly bowl: (per50g: string) => string;
    readonly bowlNumbered: (n: number) => string;
    readonly addBowl: string;
    readonly removeBowl: string;
    readonly grams: (grams: number) => string;
    readonly scoop: (grams: number) => string;
    readonly piece: string;
    readonly each: (amount: string) => string;
    readonly scoops: (count: number, grams: number) => string;
    readonly add: (name: string) => string;
    readonly more: (name: string) => string;
    readonly less: (name: string) => string;
    readonly dropIn: string;
    readonly soldOut: string;
    readonly soldOutNoted: string;
    readonly otherTab: string;
    readonly sidesTab: string;
    readonly start: (minimumGrams: number) => string;
    readonly short: (grams: number) => string;
    readonly enough: string;
    readonly big: string;
    readonly total: string;
    readonly checkout: string;
    readonly fillTo: (minimumGrams: number) => string;
    readonly back: string;
    readonly saving: string;
  };
  readonly check: {
    readonly step: string;
    readonly title: string;
    readonly pickup: (ready: string) => string;
    readonly shelf: string;
    readonly name: string;
    readonly offers: string;
    readonly pay: (total: string) => string;
    readonly payWith: string;
    readonly card: string;
    readonly qr: string;
    readonly waiting: string;
    readonly back: string;
  };
  readonly done: {
    readonly title: string;
    readonly code: string;
    readonly callNumber: (n: number) => string;
    readonly ready: (time: string) => string;
    readonly readyAsap: string;
    readonly again: string;
  };
  readonly when: {
    readonly asap: string;
    readonly at: (time: string) => string;
  };
  readonly problem: {
    readonly closed: string;
    readonly slotFull: string;
    readonly slotGone: string;
    readonly soldOut: string;
    readonly underMinimum: (minimumGrams: number) => string;
    readonly totalChanged: string;
    readonly declined: string;
    readonly onlinePaymentOff: (tapped: boolean) => string;
    readonly ended: string;
    readonly busy: string;
    readonly noAnswer: string;
    readonly other: string;
  };
}

const en: OrderingSiteStrings = {
  start: {
    kicker: 'Order ahead · Office lunch',
    title: 'Lunch,\nsorted.',
    lead: 'Build your bowl on your phone. Skip the queue, grab it hot from the pickup shelf.',
    outlet: 'Pick up at',
    outletNumbered: (n) => `Outlet ${String(n)}`,
    readyBy: 'Ready by',
    pickupAt: 'Pickup at the counter',
    asap: 'As soon as ready',
    full: 'Full',
    name: 'Name for the order',
    namePlaceholder: 'Your name',
    tray: (per50g, minimumGrams) => `Your bowl comes packed to travel. ${per50g}, ${String(minimumGrams)} g minimum.`,
    begin: 'Build my bowl',
    closed: 'Online ordering is closed right now.',
    noSlots: 'No pickup times left today.',
  },
  base: {
    step: (ready) => `Step 1 of 3 · Ready ${ready}`,
    title: 'Choose your soup',
    lead: 'The base for everything you add next.',
    fixed: (amount) => `+ ${amount} a bowl`,
    perFifty: (per50g) => per50g,
    spiceTitle: 'How much heat?',
    upToEach: (n) => `Optional, up to ${String(n)} of each`,
    upTo: (n) => `Optional, pick up to ${String(n)}`,
    pickOne: 'Optional, pick one',
    free: 'No charge',
    plus: (amount) => `+ ${amount}`,
    times: (name, n) => `${name} x${String(n)}`,
    chillies: (n) => (n === 1 ? '1 chilli' : `${String(n)} chillies`),
    next: 'Fill my tray',
    pickFirst: 'Pick a soup to continue',
    back: 'Back',
  },
  tray: {
    step: (base, spice) => `Step 2 of 3 · ${base} · ${spice}`,
    title: 'Fill your tray',
    notSpicy: 'Not spicy',
    spice: (name) => `${name} spice`,
    bowl: (per50g) => `Bowl · ${per50g}`,
    bowlNumbered: (n) => `Bowl ${String(n)}`,
    addBowl: 'Add another bowl',
    removeBowl: 'Remove this bowl',
    grams: (grams) => `${String(grams)} g`,
    scoop: (grams) => `about ${String(grams)} g a scoop`,
    piece: 'by the piece',
    each: (amount) => `${amount} each`,
    scoops: (count, grams) => `${String(count)} ${count === 1 ? 'scoop' : 'scoops'} · ${String(grams)} g`,
    add: (name) => `Add ${name}`,
    more: (name) => `One more ${name}`,
    less: (name) => `One less ${name}`,
    dropIn: 'Drop in',
    soldOut: 'Sold out',
    soldOutNoted: 'Sold out today. Thanks, we noted you wanted it.',
    otherTab: 'More',
    sidesTab: 'Sides & drinks',
    start: (minimumGrams) => `Start filling. ${String(minimumGrams)} g is the minimum bowl.`,
    short: (grams) => `${String(grams)} g more to reach the minimum`,
    enough: 'Nice bowl. Room for more if you are hungry.',
    big: 'Big lunch energy. Bring your kaki?',
    total: 'Total',
    checkout: 'Checkout',
    fillTo: (minimumGrams) => `Fill each bowl to ${String(minimumGrams)} g to check out`,
    back: 'Back to soups',
    saving: 'Saving your tray…',
  },
  check: {
    step: 'Step 3 of 3',
    title: 'Check and pay',
    pickup: (ready) => `Pickup ${ready}`,
    shelf: 'From the pickup shelf',
    offers: 'Offers',
    name: 'Name for the order',
    pay: (total) => `Pay ${total}`,
    payWith: 'Pay with',
    card: 'Card',
    qr: 'DuitNow QR',
    waiting: 'Waiting for your payment…',
    back: 'Back to tray',
  },
  done: {
    title: 'Order in.\nJom!',
    code: 'Pickup code',
    callNumber: (n) => `W ${String(n)}`,
    ready: (time) => `Ready at ${time}. Show this code at the pickup shelf.`,
    readyAsap: 'We are cooking it now. Show this code at the pickup shelf.',
    again: 'Order another',
  },
  when: {
    asap: 'as soon as possible',
    at: (time) => `at ${time}`,
  },
  problem: {
    closed: 'The outlet stopped taking online orders. Try again later.',
    slotFull: 'That pickup time just filled up. Pick another.',
    slotGone: 'That pickup time is no longer offered. Pick another.',
    soldOut: 'Something in your tray just sold out. We marked it; take it out to go on.',
    underMinimum: (minimumGrams) => `Each bowl needs at least ${String(minimumGrams)} g.`,
    totalChanged: 'A price changed since you looked. Check the new total and pay again.',
    declined: 'The payment did not go through. Nothing was charged. Try again.',
    onlinePaymentOff: (tapped) => (tapped ? "Online payment isn't open yet. Nothing was charged." : "Online payment isn't open yet."),
    ended: 'This order was closed. Start a new one.',
    busy: 'Too many orders at once. Wait a moment and try again.',
    noAnswer: 'We could not reach the restaurant. Check your connection and try again.',
    other: 'Something went wrong. Try again.',
  },
};

const zh: OrderingSiteStrings = {
  start: {
    kicker: '提前点餐 · 办公室午餐',
    title: '午餐，\n搞定。',
    lead: '用手机配好你的一碗，免排队，到取餐架拿热的。',
    outlet: '取餐门店',
    outletNumbered: (n) => `门店 ${String(n)}`,
    readyBy: '取餐时间',
    pickupAt: '到柜台取餐',
    asap: '尽快做好',
    full: '已满',
    name: '下单名字',
    namePlaceholder: '你的名字',
    tray: (per50g, minimumGrams) => `打包好方便带走。${per50g}，每碗至少 ${String(minimumGrams)} 克。`,
    begin: '开始配碗',
    closed: '目前不接受网上点餐。',
    noSlots: '今天没有可选的取餐时间了。',
  },
  base: {
    step: (ready) => `第 1 步，共 3 步 · ${ready}取餐`,
    title: '选汤底',
    lead: '接下来加的一切都靠它。',
    fixed: (amount) => `每碗加 ${amount}`,
    perFifty: (per50g) => per50g,
    spiceTitle: '要多辣？',
    upToEach: (n) => `可选，每项最多 ${String(n)} 份`,
    upTo: (n) => `可选，最多选 ${String(n)} 项`,
    pickOne: '可选，选一项',
    free: '免费',
    plus: (amount) => `+ ${amount}`,
    times: (name, n) => `${name} x${String(n)}`,
    chillies: (n) => `${String(n)} 个辣椒`,
    next: '开始装料',
    pickFirst: '先选一个汤底',
    back: '返回',
  },
  tray: {
    step: (base, spice) => `第 2 步，共 3 步 · ${base} · ${spice}`,
    title: '装满你的托盘',
    notSpicy: '不辣',
    spice: (name) => name,
    bowl: (per50g) => `一碗 · ${per50g}`,
    bowlNumbered: (n) => `第 ${String(n)} 碗`,
    addBowl: '再加一碗',
    removeBowl: '删掉这碗',
    grams: (grams) => `${String(grams)} 克`,
    scoop: (grams) => `每勺约 ${String(grams)} 克`,
    piece: '按个计',
    each: (amount) => `每个 ${amount}`,
    scoops: (count, grams) => `${String(count)} 勺 · ${String(grams)} 克`,
    add: (name) => `加 ${name}`,
    more: (name) => `多加一份 ${name}`,
    less: (name) => `少一份 ${name}`,
    dropIn: '加进去',
    soldOut: '已售完',
    soldOutNoted: '今天售完了。谢谢，我们记下你想要它。',
    otherTab: '其他',
    sidesTab: '小吃和饮料',
    start: (minimumGrams) => `开始装吧。每碗至少 ${String(minimumGrams)} 克。`,
    short: (grams) => `还差 ${String(grams)} 克`,
    enough: '不错的一碗，饿的话还能加。',
    big: '分量十足，叫上朋友？',
    total: '总计',
    checkout: '结账',
    fillTo: (minimumGrams) => `每碗装到 ${String(minimumGrams)} 克才能结账`,
    back: '返回汤底',
    saving: '正在保存…',
  },
  check: {
    step: '第 3 步，共 3 步',
    title: '确认并付款',
    pickup: (ready) => `${ready}取餐`,
    shelf: '到取餐架拿',
    offers: '优惠',
    name: '下单名字',
    pay: (total) => `付款 ${total}`,
    payWith: '付款方式',
    card: '银行卡',
    qr: 'DuitNow QR',
    waiting: '等待付款…',
    back: '返回托盘',
  },
  done: {
    title: '下单成功！',
    code: '取餐码',
    callNumber: (n) => `W ${String(n)}`,
    ready: (time) => `${time} 做好。到取餐架出示这个号码。`,
    readyAsap: '正在为你准备。到取餐架出示这个号码。',
    again: '再点一单',
  },
  when: {
    asap: '尽快',
    at: (time) => time,
  },
  problem: {
    closed: '门店暂停网上点餐，请稍后再试。',
    slotFull: '这个取餐时间刚满了，请选别的时间。',
    slotGone: '这个取餐时间已经不提供了，请选别的时间。',
    soldOut: '托盘里有东西刚售完，已标出，请拿掉后继续。',
    underMinimum: (minimumGrams) => `每碗至少 ${String(minimumGrams)} 克。`,
    totalChanged: '价格刚有变动，请看新的总额后再付款。',
    declined: '付款没有成功，没有扣款，请再试一次。',
    onlinePaymentOff: (tapped) => (tapped ? '网上付款尚未开放，没有扣款。' : '网上付款尚未开放。'),
    ended: '这张订单已关闭，请重新下单。',
    busy: '下单的人太多了，请稍等再试。',
    noAnswer: '联系不上餐厅，请检查网络后再试。',
    other: '出了点问题，请再试一次。',
  },
};

const ms: OrderingSiteStrings = {
  start: {
    kicker: 'Pesan awal · Makan tengah hari pejabat',
    title: 'Makan tengah hari,\nsiap.',
    lead: 'Isi mangkuk anda di telefon. Tak perlu beratur, ambil panas-panas di rak pengambilan.',
    outlet: 'Ambil di',
    outletNumbered: (n) => `Cawangan ${String(n)}`,
    readyBy: 'Siap pada',
    pickupAt: 'Ambil di kaunter',
    asap: 'Secepat mungkin',
    full: 'Penuh',
    name: 'Nama untuk pesanan',
    namePlaceholder: 'Nama anda',
    tray: (per50g, minimumGrams) => `Dibungkus untuk dibawa. ${per50g}, minimum ${String(minimumGrams)} g.`,
    begin: 'Isi mangkuk saya',
    closed: 'Pesanan dalam talian ditutup sekarang.',
    noSlots: 'Tiada lagi masa pengambilan hari ini.',
  },
  base: {
    step: (ready) => `Langkah 1 daripada 3 · Siap ${ready}`,
    title: 'Pilih sup anda',
    lead: 'Asas untuk semua yang anda tambah selepas ini.',
    fixed: (amount) => `+ ${amount} semangkuk`,
    perFifty: (per50g) => per50g,
    spiceTitle: 'Berapa pedas?',
    upToEach: (n) => `Tidak wajib, sehingga ${String(n)} setiap satu`,
    upTo: (n) => `Tidak wajib, pilih sehingga ${String(n)}`,
    pickOne: 'Tidak wajib, pilih satu',
    free: 'Percuma',
    plus: (amount) => `+ ${amount}`,
    times: (name, n) => `${name} x${String(n)}`,
    chillies: (n) => `${String(n)} cili`,
    next: 'Isi dulang saya',
    pickFirst: 'Pilih sup untuk teruskan',
    back: 'Kembali',
  },
  tray: {
    step: (base, spice) => `Langkah 2 daripada 3 · ${base} · ${spice}`,
    title: 'Isi dulang anda',
    notSpicy: 'Tidak pedas',
    spice: (name) => `Pedas ${name}`,
    bowl: (per50g) => `Mangkuk · ${per50g}`,
    bowlNumbered: (n) => `Mangkuk ${String(n)}`,
    addBowl: 'Tambah mangkuk lagi',
    removeBowl: 'Buang mangkuk ini',
    grams: (grams) => `${String(grams)} g`,
    scoop: (grams) => `kira-kira ${String(grams)} g satu senduk`,
    piece: 'ikut biji',
    each: (amount) => `${amount} sebiji`,
    scoops: (count, grams) => `${String(count)} senduk · ${String(grams)} g`,
    add: (name) => `Tambah ${name}`,
    more: (name) => `Satu lagi ${name}`,
    less: (name) => `Kurang satu ${name}`,
    dropIn: 'Masukkan',
    soldOut: 'Habis',
    soldOutNoted: 'Habis hari ini. Terima kasih, kami catat anda mahukannya.',
    otherTab: 'Lain-lain',
    sidesTab: 'Sampingan & minuman',
    start: (minimumGrams) => `Mula mengisi. Minimum semangkuk ${String(minimumGrams)} g.`,
    short: (grams) => `${String(grams)} g lagi untuk capai minimum`,
    enough: 'Mangkuk yang bagus. Boleh tambah lagi kalau lapar.',
    big: 'Makan besar. Ajak kaki?',
    total: 'Jumlah',
    checkout: 'Bayar',
    fillTo: (minimumGrams) => `Isi setiap mangkuk hingga ${String(minimumGrams)} g untuk bayar`,
    back: 'Kembali ke sup',
    saving: 'Menyimpan dulang anda…',
  },
  check: {
    step: 'Langkah 3 daripada 3',
    title: 'Semak dan bayar',
    pickup: (ready) => `Ambil ${ready}`,
    shelf: 'Dari rak pengambilan',
    offers: 'Tawaran',
    name: 'Nama untuk pesanan',
    pay: (total) => `Bayar ${total}`,
    payWith: 'Bayar dengan',
    card: 'Kad',
    qr: 'DuitNow QR',
    waiting: 'Menunggu bayaran anda…',
    back: 'Kembali ke dulang',
  },
  done: {
    title: 'Pesanan masuk.\nJom!',
    code: 'Kod pengambilan',
    callNumber: (n) => `W ${String(n)}`,
    ready: (time) => `Siap pada ${time}. Tunjukkan kod ini di rak pengambilan.`,
    readyAsap: 'Kami sedang memasaknya. Tunjukkan kod ini di rak pengambilan.',
    again: 'Pesan lagi',
  },
  when: {
    asap: 'secepat mungkin',
    at: (time) => `pada ${time}`,
  },
  problem: {
    closed: 'Cawangan berhenti menerima pesanan dalam talian. Cuba lagi nanti.',
    slotFull: 'Masa pengambilan itu baru penuh. Pilih yang lain.',
    slotGone: 'Masa pengambilan itu tidak ditawarkan lagi. Pilih yang lain.',
    soldOut: 'Sesuatu dalam dulang anda baru habis. Kami tandakan; keluarkannya untuk teruskan.',
    underMinimum: (minimumGrams) => `Setiap mangkuk perlu sekurang-kurangnya ${String(minimumGrams)} g.`,
    totalChanged: 'Harga berubah sejak anda lihat. Semak jumlah baharu dan bayar semula.',
    declined: 'Bayaran tidak berjaya. Tiada caj dibuat. Cuba lagi.',
    onlinePaymentOff: (tapped) => (tapped ? 'Bayaran dalam talian belum dibuka. Tiada caj dibuat.' : 'Bayaran dalam talian belum dibuka.'),
    ended: 'Pesanan ini ditutup. Mulakan yang baharu.',
    busy: 'Terlalu banyak pesanan serentak. Tunggu sebentar dan cuba lagi.',
    noAnswer: 'Kami tidak dapat menghubungi restoran. Semak sambungan anda dan cuba lagi.',
    other: 'Ada masalah. Cuba lagi.',
  },
};

export const t: OrderingSiteStrings = byLocale({ en, zh, ms });
