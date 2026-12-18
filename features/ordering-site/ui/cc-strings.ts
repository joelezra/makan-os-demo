import { byLocale } from '@makan/command-center/kit';

/** Every word the ordering site's command-center pages show (the settings and online orders pages), one object per locale of the same type. */
export interface OrderingSiteStaffStrings {
  readonly common: {
    readonly loading: string;
    readonly loadFailed: string;
    readonly outlet: string;
    readonly noOutlet: string;
    readonly testOutlet: (name: string) => string;
    readonly unknownOutlet: string;
  };
  readonly settings: {
    readonly title: string;
    readonly lead: string;
    readonly notSetYet: string;
    readonly site: { readonly title: string; readonly lead: string };
    readonly open: string;
    readonly openHint: string;
    readonly pickup: string;
    readonly delivery: string;
    readonly deliveryHint: string;
    readonly groupOrders: string;
    readonly windows: { readonly title: string; readonly lead: string };
    readonly payWindowMinutes: { readonly label: string; readonly hint: string };
    readonly lateShareMinutes: { readonly label: string; readonly hint: string };
    readonly cutOffMinutes: { readonly label: string; readonly hint: string };
    readonly untouchedMinutes: { readonly label: string; readonly hint: string };
    readonly slots: { readonly title: string; readonly lead: string; readonly offer: string; readonly offerHint: string };
    readonly from: { readonly label: string; readonly hint: string };
    readonly until: { readonly label: string; readonly hint: string };
    readonly slotMinutes: { readonly label: string; readonly hint: string };
    readonly leadMinutes: { readonly label: string; readonly hint: string };
    readonly ordersPerSlot: { readonly label: string; readonly hint: string };
    readonly optional: string;
    readonly wholeNumber: (min: number, max: number) => string;
    readonly timeOfDay: string;
    readonly fromBeforeUntil: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly saveFailed: string;
    readonly deliveryNotSetUp: string;
  };
  readonly money: {
    readonly title: string;
    readonly lead: string;
    readonly ownerOnly: string;
    readonly deliveryFee: { readonly label: string; readonly hint: string };
    readonly deliveryMinimum: { readonly label: string; readonly hint: string };
    readonly deliveryArea: { readonly label: string; readonly hint: string };
    readonly minimumShare: { readonly label: string; readonly hint: string };
    readonly notSet: string;
    readonly amount: string;
    readonly postcodes: (bad: string) => string;
    readonly tooManyPostcodes: (most: number) => string;
    readonly postcodeCount: (count: string) => string;
    readonly save: string;
    readonly saved: string;
    readonly saveFailed: string;
  };
  readonly orders: {
    readonly title: string;
    readonly lead: string;
    readonly none: string;
    readonly columns: { readonly call: string; readonly pickup: string; readonly lines: string; readonly paid: string; readonly action: string };
    readonly callNumber: (number: number) => string;
    readonly asap: string;
    readonly readyAt: (time: string) => string;
    readonly slotAt: (time: string) => string;
    readonly delivery: string;
    readonly placedAt: (time: string) => string;
    readonly portions: (count: number) => string;
    readonly times: (count: number) => string;
    readonly paid: string;
    readonly paidNotTaken: string;
    readonly collected: string;
    readonly collect: string;
    readonly collecting: string;
    readonly collectOf: (call: string) => string;
    readonly collectFailed: string;
    readonly unknownOrder: string;
    readonly notPaidYet: string;
  };
}

const en: OrderingSiteStaffStrings = {
  common: {
    loading: 'Loading…',
    loadFailed: 'Could not load the ordering site. Try again.',
    outlet: 'Outlet',
    noOutlet: 'Add an outlet first: the ordering site is set per outlet.',
    testOutlet: (name) => `${name} (test)`,
    unknownOutlet: 'That outlet is not in this group any more.',
  },
  settings: {
    title: 'Ordering site',
    lead: "How this outlet's ordering site takes orders. Changes reach the site within a minute.",
    notSetYet: 'This outlet has not set up its ordering site yet: it takes no orders until it is opened here.',
    site: { title: 'Taking orders', lead: 'Whether the site takes orders, and how diners get them.' },
    open: 'Ordering site open',
    openHint: 'Off: the site shows the outlet as closed and takes no new order.',
    pickup: 'Pickup',
    delivery: 'Delivery',
    deliveryHint: 'Delivery can be switched on once the owner sets the delivery fee, minimum and area below.',
    groupOrders: 'Group orders',
    windows: { title: 'Paying', lead: 'How long diners have to pay.' },
    payWindowMinutes: { label: 'Pay window (minutes)', hint: 'How long a group has to pay every share once the order is priced.' },
    lateShareMinutes: { label: 'Late-share window (minutes)', hint: 'Extra time for a diner whose share is still unpaid when the pay window ends.' },
    cutOffMinutes: { label: 'Stop taking orders before closing (minutes)', hint: 'Empty: orders are taken until the outlet closes.' },
    untouchedMinutes: { label: 'End an untouched order after (minutes)', hint: 'An unpaid order nobody has touched for this long ends. Empty: 3 hours.' },
    slots: { title: 'Pickup slots', lead: 'The times a diner can pick to collect an order.', offer: 'Offer pickup slots', offerHint: 'Off: diners order for as soon as possible only.' },
    from: { label: 'First slot at', hint: 'As 24-hour time, like 11:00.' },
    until: { label: 'Last slot ends at', hint: 'As 24-hour time, like 14:30.' },
    slotMinutes: { label: 'Slot length (minutes)', hint: 'From 5 to 120.' },
    leadMinutes: { label: 'Earliest slot from now (minutes)', hint: 'How long the kitchen needs before the first slot a diner can pick.' },
    ordersPerSlot: { label: 'Most orders per slot', hint: 'Empty: no limit.' },
    optional: 'optional',
    wholeNumber: (min, max) => `Type a whole number from ${String(min)} to ${String(max)}.`,
    timeOfDay: 'Type a 24-hour time, like 11:00.',
    fromBeforeUntil: 'The first slot must start before the last one ends.',
    save: 'Save ordering site',
    saving: 'Saving…',
    saved: 'Saved.',
    saveFailed: 'Could not save the ordering site. Try again.',
    deliveryNotSetUp: 'Delivery is not set up yet: the owner needs to set the delivery fee, minimum and area first.',
  },
  money: {
    title: 'Delivery and minimum share',
    lead: "The money the ordering site asks of diners. Only the owner sets these.",
    ownerOnly: 'Only the owner can change these.',
    deliveryFee: { label: 'Delivery fee', hint: 'A flat fee added to a delivery order. Empty: not set.' },
    deliveryMinimum: { label: 'Delivery minimum', hint: 'The least a delivery order must come to. Empty: not set.' },
    deliveryArea: { label: 'Delivery area (postcodes)', hint: 'The postcodes the outlet delivers to, separated by commas or spaces.' },
    minimumShare: { label: 'Minimum share', hint: "The least one diner's share of a group order can be. Empty: none." },
    notSet: 'Not set',
    amount: 'Type an amount, like 5 or 2.50.',
    postcodes: (bad) => `${bad} is not a postcode: type digits and capital letters only.`,
    tooManyPostcodes: (most) => `The delivery area holds at most ${String(most)} postcodes.`,
    postcodeCount: (count) => `${count} postcodes`,
    save: 'Save delivery and minimum share',
    saved: 'Saved.',
    saveFailed: 'Could not save the delivery and minimum share. Try again.',
  },
  orders: {
    title: 'Online orders',
    lead: "Today's paid online orders at this outlet. Tap Collected when a diner takes their order.",
    none: 'No paid online orders today yet.',
    columns: { call: 'Call number', pickup: 'Pickup', lines: 'Order', paid: 'Paid', action: 'Handed over' },
    callNumber: (number) => `W${String(number)}`,
    asap: 'As soon as possible',
    readyAt: (time) => `Ready at ${time}`,
    slotAt: (time) => `Slot at ${time}`,
    delivery: 'Delivery',
    placedAt: (time) => `Paid at ${time}`,
    portions: (count) => `${String(count)} portions`,
    times: (count) => `×${String(count)}`,
    paid: 'Paid',
    paidNotTaken: 'Paid, money not yet taken',
    collected: 'Collected',
    collect: 'Collected',
    collecting: 'Saving…',
    collectOf: (call) => `Mark ${call} collected`,
    collectFailed: 'Could not mark the order collected. Try again.',
    unknownOrder: 'That order is not at this outlet.',
    notPaidYet: 'That order is not paid yet, so it cannot be collected.',
  },
};

const ms: OrderingSiteStaffStrings = {
  common: {
    loading: 'Memuatkan…',
    loadFailed: 'Tidak dapat memuatkan laman pesanan. Cuba lagi.',
    outlet: 'Cawangan',
    noOutlet: 'Tambah cawangan dahulu: laman pesanan ditetapkan bagi setiap cawangan.',
    testOutlet: (name) => `${name} (ujian)`,
    unknownOutlet: 'Cawangan itu sudah tiada dalam kumpulan ini.',
  },
  settings: {
    title: 'Laman pesanan',
    lead: 'Cara laman pesanan cawangan ini menerima pesanan. Perubahan sampai ke laman dalam masa seminit.',
    notSetYet: 'Cawangan ini belum menyediakan laman pesanannya: tiada pesanan diterima sehingga ia dibuka di sini.',
    site: { title: 'Menerima pesanan', lead: 'Sama ada laman menerima pesanan, dan cara pelanggan mendapatkannya.' },
    open: 'Laman pesanan dibuka',
    openHint: 'Tutup: laman menunjukkan cawangan ditutup dan tidak menerima pesanan baharu.',
    pickup: 'Ambil sendiri',
    delivery: 'Penghantaran',
    deliveryHint: 'Penghantaran boleh dihidupkan setelah pemilik menetapkan caj, minimum dan kawasan penghantaran di bawah.',
    groupOrders: 'Pesanan berkumpulan',
    windows: { title: 'Pembayaran', lead: 'Berapa lama pelanggan ada untuk membayar.' },
    payWindowMinutes: { label: 'Tempoh bayar (minit)', hint: 'Berapa lama kumpulan ada untuk membayar setiap bahagian setelah pesanan diharga.' },
    lateShareMinutes: { label: 'Tempoh bahagian lewat (minit)', hint: 'Masa tambahan bagi pelanggan yang bahagiannya belum dibayar apabila tempoh bayar tamat.' },
    cutOffMinutes: { label: 'Berhenti menerima pesanan sebelum tutup (minit)', hint: 'Kosong: pesanan diterima sehingga cawangan tutup.' },
    untouchedMinutes: { label: 'Tamatkan pesanan yang tidak disentuh selepas (minit)', hint: 'Pesanan belum dibayar yang tidak disentuh selama ini akan tamat. Kosong: 3 jam.' },
    slots: { title: 'Slot ambil', lead: 'Waktu yang boleh dipilih pelanggan untuk mengambil pesanan.', offer: 'Tawarkan slot ambil', offerHint: 'Tutup: pelanggan memesan untuk secepat mungkin sahaja.' },
    from: { label: 'Slot pertama pada', hint: 'Dalam waktu 24 jam, contohnya 11:00.' },
    until: { label: 'Slot terakhir tamat pada', hint: 'Dalam waktu 24 jam, contohnya 14:30.' },
    slotMinutes: { label: 'Panjang slot (minit)', hint: 'Dari 5 hingga 120.' },
    leadMinutes: { label: 'Slot terawal dari sekarang (minit)', hint: 'Berapa lama dapur perlukan sebelum slot pertama yang boleh dipilih.' },
    ordersPerSlot: { label: 'Pesanan paling banyak setiap slot', hint: 'Kosong: tiada had.' },
    optional: 'pilihan',
    wholeNumber: (min, max) => `Taip nombor bulat dari ${String(min)} hingga ${String(max)}.`,
    timeOfDay: 'Taip waktu 24 jam, contohnya 11:00.',
    fromBeforeUntil: 'Slot pertama mesti bermula sebelum slot terakhir tamat.',
    save: 'Simpan laman pesanan',
    saving: 'Menyimpan…',
    saved: 'Disimpan.',
    saveFailed: 'Tidak dapat menyimpan laman pesanan. Cuba lagi.',
    deliveryNotSetUp: 'Penghantaran belum disediakan: pemilik perlu menetapkan caj, minimum dan kawasan penghantaran dahulu.',
  },
  money: {
    title: 'Penghantaran dan bahagian minimum',
    lead: 'Wang yang diminta laman pesanan daripada pelanggan. Hanya pemilik menetapkannya.',
    ownerOnly: 'Hanya pemilik boleh mengubahnya.',
    deliveryFee: { label: 'Caj penghantaran', hint: 'Caj tetap yang ditambah pada pesanan penghantaran. Kosong: belum ditetapkan.' },
    deliveryMinimum: { label: 'Minimum penghantaran', hint: 'Jumlah paling sedikit bagi pesanan penghantaran. Kosong: belum ditetapkan.' },
    deliveryArea: { label: 'Kawasan penghantaran (poskod)', hint: 'Poskod yang dihantar oleh cawangan, dipisahkan dengan koma atau ruang.' },
    minimumShare: { label: 'Bahagian minimum', hint: 'Bahagian paling sedikit seorang pelanggan dalam pesanan berkumpulan. Kosong: tiada.' },
    notSet: 'Belum ditetapkan',
    amount: 'Taip jumlah, contohnya 5 atau 2.50.',
    postcodes: (bad) => `${bad} bukan poskod: taip digit dan huruf besar sahaja.`,
    tooManyPostcodes: (most) => `Kawasan penghantaran memuatkan paling banyak ${String(most)} poskod.`,
    postcodeCount: (count) => `${count} poskod`,
    save: 'Simpan penghantaran dan bahagian minimum',
    saved: 'Disimpan.',
    saveFailed: 'Tidak dapat menyimpan penghantaran dan bahagian minimum. Cuba lagi.',
  },
  orders: {
    title: 'Pesanan dalam talian',
    lead: 'Pesanan dalam talian yang dibayar hari ini di cawangan ini. Tekan Diambil apabila pelanggan mengambil pesanannya.',
    none: 'Belum ada pesanan dalam talian yang dibayar hari ini.',
    columns: { call: 'Nombor panggilan', pickup: 'Ambil', lines: 'Pesanan', paid: 'Dibayar', action: 'Diserahkan' },
    callNumber: (number) => `W${String(number)}`,
    asap: 'Secepat mungkin',
    readyAt: (time) => `Siap pada ${time}`,
    slotAt: (time) => `Slot pada ${time}`,
    delivery: 'Penghantaran',
    placedAt: (time) => `Dibayar pada ${time}`,
    portions: (count) => `${String(count)} bahagian`,
    times: (count) => `×${String(count)}`,
    paid: 'Dibayar',
    paidNotTaken: 'Dibayar, wang belum diambil',
    collected: 'Diambil',
    collect: 'Diambil',
    collecting: 'Menyimpan…',
    collectOf: (call) => `Tandakan ${call} diambil`,
    collectFailed: 'Tidak dapat menandakan pesanan diambil. Cuba lagi.',
    unknownOrder: 'Pesanan itu bukan di cawangan ini.',
    notPaidYet: 'Pesanan itu belum dibayar, jadi ia tidak boleh diambil.',
  },
};

const zh: OrderingSiteStaffStrings = {
  common: {
    loading: '正在载入…',
    loadFailed: '无法载入点餐网站。请再试一次。',
    outlet: '分店',
    noOutlet: '请先添加分店：点餐网站按分店设置。',
    testOutlet: (name) => `${name}（测试）`,
    unknownOutlet: '该分店已不在此集团内。',
  },
  settings: {
    title: '点餐网站',
    lead: '此分店的点餐网站如何接单。更改会在一分钟内生效。',
    notSetYet: '此分店尚未设置点餐网站：在此开启之前不会接单。',
    site: { title: '接单', lead: '网站是否接单，以及顾客如何取餐。' },
    open: '点餐网站开放',
    openHint: '关闭：网站显示分店已关闭，不接新订单。',
    pickup: '自取',
    delivery: '外送',
    deliveryHint: '店主在下方设好外送费、最低消费和外送范围后，才能开启外送。',
    groupOrders: '团体订单',
    windows: { title: '付款', lead: '顾客有多长时间付款。' },
    payWindowMinutes: { label: '付款时限（分钟）', hint: '订单计价后，团体付清每一份的时限。' },
    lateShareMinutes: { label: '迟付时限（分钟）', hint: '付款时限结束时仍未付款的顾客可多得的时间。' },
    cutOffMinutes: { label: '打烊前停止接单（分钟）', hint: '留空：接单直到分店打烊。' },
    untouchedMinutes: { label: '无人操作的订单结束时间（分钟）', hint: '未付款且无人操作达此时长的订单会结束。留空：3小时。' },
    slots: { title: '自取时段', lead: '顾客可选择的取餐时间。', offer: '提供自取时段', offerHint: '关闭：顾客只能选择尽快取餐。' },
    from: { label: '第一个时段开始于', hint: '24 小时制，例如 11:00。' },
    until: { label: '最后一个时段结束于', hint: '24 小时制，例如 14:30。' },
    slotMinutes: { label: '时段长度（分钟）', hint: '5 至 120。' },
    leadMinutes: { label: '最早时段距现在（分钟）', hint: '厨房在顾客可选的第一个时段前需要的时间。' },
    ordersPerSlot: { label: '每个时段最多订单', hint: '留空：不限。' },
    optional: '可选',
    wholeNumber: (min, max) => `请输入 ${String(min)} 至 ${String(max)} 的整数。`,
    timeOfDay: '请输入 24 小时制时间，例如 11:00。',
    fromBeforeUntil: '第一个时段必须在最后一个时段结束前开始。',
    save: '保存点餐网站',
    saving: '正在保存…',
    saved: '已保存。',
    saveFailed: '无法保存点餐网站。请再试一次。',
    deliveryNotSetUp: '外送尚未设置：店主需先设好外送费、最低消费和外送范围。',
  },
  money: {
    title: '外送与最低分摊',
    lead: '点餐网站向顾客收取的金额。只有店主可以设置。',
    ownerOnly: '只有店主可以更改。',
    deliveryFee: { label: '外送费', hint: '外送订单另加的固定费用。留空：未设置。' },
    deliveryMinimum: { label: '外送最低消费', hint: '外送订单的最低金额。留空：未设置。' },
    deliveryArea: { label: '外送范围（邮区编号）', hint: '分店外送的邮区编号，以逗号或空格分隔。' },
    minimumShare: { label: '最低分摊', hint: '团体订单中每位顾客最少的分摊金额。留空：无。' },
    notSet: '未设置',
    amount: '请输入金额，例如 5 或 2.50。',
    postcodes: (bad) => `${bad} 不是邮区编号：只能输入数字和大写字母。`,
    tooManyPostcodes: (most) => `外送范围最多 ${String(most)} 个邮区编号。`,
    postcodeCount: (count) => `${count} 个邮区编号`,
    save: '保存外送与最低分摊',
    saved: '已保存。',
    saveFailed: '无法保存外送与最低分摊。请再试一次。',
  },
  orders: {
    title: '网上订单',
    lead: '此分店今天已付款的网上订单。顾客取餐时按「已取」。',
    none: '今天还没有已付款的网上订单。',
    columns: { call: '取餐号', pickup: '取餐', lines: '订单', paid: '付款', action: '交付' },
    callNumber: (number) => `W${String(number)}`,
    asap: '尽快',
    readyAt: (time) => `${time} 备好`,
    slotAt: (time) => `${time} 时段`,
    delivery: '外送',
    placedAt: (time) => `${time} 付款`,
    portions: (count) => `${String(count)} 份`,
    times: (count) => `×${String(count)}`,
    paid: '已付款',
    paidNotTaken: '已付款，款项尚未扣取',
    collected: '已取',
    collect: '已取',
    collecting: '正在保存…',
    collectOf: (call) => `将 ${call} 标为已取`,
    collectFailed: '无法将订单标为已取。请再试一次。',
    unknownOrder: '该订单不属于此分店。',
    notPaidYet: '该订单尚未付款，不能标为已取。',
  },
};

export const t: OrderingSiteStaffStrings = byLocale({ en, zh, ms });
