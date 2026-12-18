import { byLocale } from '@makan/command-center/kit/stock-station';
import type { feature } from '../../domain/index.ts';
import type { BASE_UNITS, DOCUMENT_KINDS } from '../../domain/values.ts';

type BaseUnit = (typeof BASE_UNITS)[number];
type DocumentKind = (typeof DOCUMENT_KINDS)[number];

type StockStationCommand = 'record supplier delivery' | 'send transfer' | 'receive transfer' | 'record waste';

/** Every refusal of the commands the stock phone records: each has its words on the phone, so a refusal added to one of them fails tsc here until it is worded. */
export type StockStationRefusal = (typeof feature)['commands'][StockStationCommand]['refuses'][number];

/** Every word the stock station app's WMS pages show, one object per locale of the same type. */
export interface StockStationWmsStrings {
  readonly home: {
    readonly title: string;
    readonly lead: string;
    readonly supplierDelivery: string;
    readonly sendTransfer: string;
    readonly receiveTransfer: string;
    readonly waste: string;
  };
  readonly common: {
    readonly back: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly retry: string;
    readonly recording: string;
    readonly failed: string;
    readonly noConnection: string;
    readonly findStockItem: string;
    readonly noMatch: string;
    readonly quantity: string;
    readonly packs: string;
    readonly inBaseUnits: string;
    readonly remove: string;
    readonly linesTitle: string;
    readonly noLines: string;
    readonly needsLines: string;
    readonly needsQuantity: string;
    readonly another: string;
    readonly onHand: (count: string) => string;
    readonly baseUnit: Readonly<Record<BaseUnit, string>>;
  };
  readonly delivery: {
    readonly title: string;
    readonly step: string;
    readonly supplier: string;
    readonly findSupplier: string;
    readonly document: string;
    readonly documentKind: Readonly<Record<DocumentKind, string>>;
    readonly documentNumber: string;
    readonly cost: string;
    readonly lot: string;
    readonly expiry: string;
    readonly needsSupplier: string;
    readonly needsDocument: string;
    readonly needsCost: string;
    readonly needsLot: string;
    readonly record: string;
    readonly recorded: string;
    readonly recordedLead: (supplier: string, lines: number) => string;
  };
  readonly send: {
    readonly title: string;
    readonly step: string;
    readonly to: string;
    readonly needsTo: string;
    readonly nothingOnHand: string;
    readonly record: string;
    readonly recorded: string;
    readonly recordedLead: (to: string, lines: number) => string;
  };
  readonly refused: Readonly<Record<StockStationRefusal, string>>;
  readonly receive: {
    readonly title: string;
    readonly step: string;
    readonly pick: string;
    readonly none: string;
    readonly from: (from: string, day: string) => string;
    readonly sent: (count: string) => string;
    readonly received: string;
    readonly record: string;
    readonly recorded: string;
    readonly recordedLead: (from: string) => string;
  };
  readonly waste: {
    readonly title: string;
    readonly step: string;
    readonly item: string;
    readonly change: string;
    readonly weight: string;
    readonly reason: string;
    readonly photos: string;
    readonly photosLead: string;
    readonly takePhoto: string;
    readonly takeAnother: string;
    readonly removePhoto: string;
    readonly sendingPhotos: string;
    readonly photoFailed: string;
    readonly needsItem: string;
    readonly needsReason: string;
    readonly needsPhoto: string;
    readonly record: string;
    readonly recorded: string;
    readonly recordedLead: (item: string, quantity: string) => string;
    readonly recent: string;
    readonly none: string;
    readonly entry: (quantity: string, reason: string, time: string) => string;
    readonly signedOff: string;
    readonly waiting: string;
  };
}

const en: StockStationWmsStrings = {
  home: {
    title: 'Stock phone',
    lead: 'What came in or went out at this stock location',
    supplierDelivery: "Record a supplier's delivery",
    sendTransfer: 'Send a transfer',
    receiveTransfer: 'Receive a transfer',
    waste: 'Log waste',
  },
  common: {
    back: 'Back',
    loading: 'Loading…',
    loadFailed: 'This did not load. Try again.',
    retry: 'Try again',
    recording: 'Recording…',
    failed: 'This was not recorded. Try again.',
    noConnection: 'No connection, so this was not recorded yet. Try again when the phone is back online.',
    findStockItem: 'Find a stock item',
    noMatch: 'No stock item matches that.',
    quantity: 'Quantity',
    packs: 'Counted in',
    inBaseUnits: 'Units',
    remove: 'Remove',
    linesTitle: 'Counted so far',
    noLines: 'Find a stock item above to add it.',
    needsLines: 'Add at least one stock item.',
    needsQuantity: 'Key a quantity above zero on every line.',
    another: 'Record another',
    onHand: (count) => `${count} on hand`,
    baseUnit: { gram: 'g', millilitre: 'ml', piece: 'pcs' },
  },
  delivery: {
    title: "Supplier's delivery",
    step: 'Counted at the door',
    supplier: 'Supplier',
    findSupplier: 'Find a supplier',
    document: 'Document',
    documentKind: { invoice: 'Invoice', 'delivery order': 'Delivery order', other: 'Other' },
    documentNumber: 'Document number',
    cost: 'Cost before tax',
    lot: 'Lot',
    expiry: 'Expiry date (YYYY-MM-DD)',
    needsSupplier: 'Pick the supplier.',
    needsDocument: "Pick the document and key its number, as printed.",
    needsCost: 'Key the cost before tax on every line, as the document shows it.',
    needsLot: 'Key the lot and the expiry date for each stock item that keeps them.',
    record: 'Record the delivery',
    recorded: 'Delivery recorded',
    recordedLead: (supplier, lines) => `${supplier}: ${String(lines)} ${lines === 1 ? 'line' : 'lines'} added to stock on hand here.`,
  },
  send: {
    title: 'Send a transfer',
    step: 'Leaving this stock location',
    to: 'Send to',
    needsTo: 'Pick where it goes.',
    nothingOnHand: 'Nothing is on hand here to send.',
    record: 'Send the transfer',
    recorded: 'Transfer sent',
    recordedLead: (to, lines) => `${String(lines)} ${lines === 1 ? 'line' : 'lines'} on the way to ${to}.`,
  },
  refused: {
    'another stock location': 'This phone records only for its own stock location.',
    'unknown stock location': 'That stock location is not on the list.',
    'stock location ended': 'That stock location is no longer used.',
    'unknown supplier': 'That supplier is not on the list.',
    'supplier ended': 'That supplier is no longer used.',
    'supplier document needed': 'Pick the document and key its number.',
    'document number already recorded': "This supplier's document is recorded already.",
    'day in the future': 'The day cannot be in the future.',
    'day before opening balance': "This stock location's opening balance is not recorded yet. Ask a manager to record it on the command centre.",
    'stock month closed': 'That stock month is closed.',
    'no legal entity': 'This stock location has no company set. Ask an owner to set it on the command centre.',
    'unknown stock item': 'A stock item is not on the list.',
    'stock item ended': 'A stock item is no longer used.',
    'quantity of zero': 'Key a quantity above zero on every line.',
    'cost or pack on nothing taken in': 'A line with nothing taken in has no cost or pack.',
    'unknown pack': 'A stock item does not come in that pack.',
    'unit price does not match cost': "A line's cost does not match its unit price.",
    'lot and expiry needed': 'Key the lot and the expiry date for each stock item that keeps them.',
    'lot and expiry not kept': 'A stock item keeps no lot or expiry date.',
    'same stock location': 'A transfer goes to another stock location.',
    'unknown outlet order': 'That outlet order is not on the list.',
    'outlet order already sent': 'That outlet order is sent already.',
    'outlet order withdrawn': 'That outlet order was withdrawn.',
    'outlet order between other stock locations': 'That outlet order is between other stock locations.',
    'stock item not on that order line': 'A stock item is not on that order line.',
    'more than on hand': 'That is more than is on hand here.',
    'unknown transfer': 'That transfer is not on the list.',
    'transfer already received': 'That transfer is received already.',
    'transfer withdrawn': 'That transfer was withdrawn.',
    'not the receiving stock location': 'That transfer is going to another stock location.',
    'not a line of the transfer': 'A line is not on that transfer.',
    'no gps reading': 'This phone could not read its location. Turn on location for this page and try again.',
    'away from stock location': 'This phone reads itself too far from its stock location, or cannot read its location closely or recently enough, to record here. Move closer, or step near a window, and try again.',
    'unknown waste reason': 'That reason is not on the list. Pick another.',
  },
  receive: {
    title: 'Receive a transfer',
    step: 'Arriving at this stock location',
    pick: 'On the way here',
    none: 'Nothing is on the way here.',
    from: (from, day) => `From ${from}, sent ${day}`,
    sent: (count) => `${count} sent`,
    received: 'Received',
    record: 'Record what arrived',
    recorded: 'Transfer received',
    recordedLead: (from) => `What arrived from ${from} is now on hand here.`,
  },
  waste: {
    title: 'Log waste',
    step: 'Thrown away here',
    item: 'What was thrown away',
    change: 'Pick another',
    weight: 'Weight on the scale',
    reason: 'Why',
    photos: 'Photos on the scale',
    photosLead: 'Put it on the scale and take a photo that shows the weight.',
    takePhoto: 'Take a photo',
    takeAnother: 'Take another photo',
    removePhoto: 'Remove photo',
    sendingPhotos: 'Sending photos…',
    photoFailed: 'A photo did not send. Take it again.',
    needsItem: 'Pick what was thrown away.',
    needsReason: 'Pick why it was thrown away.',
    needsPhoto: 'Take at least one photo of it on the scale.',
    record: 'Log the waste',
    recorded: 'Waste logged',
    recordedLead: (item, quantity) => `${item}, ${quantity}, is off stock here. A manager signs it off with the photos.`,
    recent: 'Logged here lately',
    none: 'Nothing logged here yet.',
    entry: (quantity, reason, time) => `${quantity} · ${reason} · ${time}`,
    signedOff: 'Signed off',
    waiting: 'Waiting for sign-off',
  },
};

const zh: StockStationWmsStrings = {
  home: {
    title: '库存手机',
    lead: '记录此库存地点的进出货',
    supplierDelivery: '记录供应商送货',
    sendTransfer: '发出调拨',
    receiveTransfer: '接收调拨',
    waste: '记录报废',
  },
  common: {
    back: '返回',
    loading: '加载中…',
    loadFailed: '加载失败，请重试。',
    retry: '重试',
    recording: '记录中…',
    failed: '未能记录，请重试。',
    noConnection: '没有网络连接，尚未记录。手机恢复网络后请重试。',
    findStockItem: '查找库存品',
    noMatch: '没有匹配的库存品。',
    quantity: '数量',
    packs: '计数单位',
    inBaseUnits: '单位',
    remove: '移除',
    linesTitle: '已清点',
    noLines: '在上方查找库存品以添加。',
    needsLines: '请至少添加一个库存品。',
    needsQuantity: '每一行请输入大于零的数量。',
    another: '再记录一笔',
    onHand: (count) => `现有 ${count}`,
    baseUnit: { gram: '克', millilitre: '毫升', piece: '件' },
  },
  delivery: {
    title: '供应商送货',
    step: '在门口清点',
    supplier: '供应商',
    findSupplier: '查找供应商',
    document: '单据',
    documentKind: { invoice: '发票', 'delivery order': '送货单', other: '其他' },
    documentNumber: '单据编号',
    cost: '税前成本',
    lot: '批号',
    expiry: '有效期（YYYY-MM-DD）',
    needsSupplier: '请选择供应商。',
    needsDocument: '请选择单据并按印刷输入编号。',
    needsCost: '每一行请按单据输入税前成本。',
    needsLot: '需要批号的库存品，请输入批号和有效期。',
    record: '记录送货',
    recorded: '送货已记录',
    recordedLead: (supplier, lines) => `${supplier}：${String(lines)} 行已加入此处库存。`,
  },
  send: {
    title: '发出调拨',
    step: '离开此库存地点',
    to: '发往',
    needsTo: '请选择目的地。',
    nothingOnHand: '此处没有可发出的库存。',
    record: '发出调拨',
    recorded: '调拨已发出',
    recordedLead: (to, lines) => `${String(lines)} 行正在发往 ${to}。`,
  },
  refused: {
    'another stock location': '这部手机只能为它自己的库存地点记录。',
    'unknown stock location': '该库存地点不在列表中。',
    'stock location ended': '该库存地点已停用。',
    'unknown supplier': '该供应商不在列表中。',
    'supplier ended': '该供应商已停用。',
    'supplier document needed': '请选择单据并输入单号。',
    'document number already recorded': '该供应商的这张单据已记录过。',
    'day in the future': '日期不能是将来的日子。',
    'day before opening balance': '此库存地点尚未记录期初库存，请经理在指挥中心记录。',
    'stock month closed': '该库存月份已结账。',
    'no legal entity': '此库存地点尚未设置公司，请业主在指挥中心设置。',
    'unknown stock item': '有库存品项不在列表中。',
    'stock item ended': '有库存品项已停用。',
    'quantity of zero': '每一行请输入大于零的数量。',
    'cost or pack on nothing taken in': '没有收货的行不能有成本或包装。',
    'unknown pack': '有库存品项没有这种包装。',
    'unit price does not match cost': '有一行的成本与单价不符。',
    'lot and expiry needed': '有批号的库存品项请输入批号和到期日。',
    'lot and expiry not kept': '有库存品项不记录批号和到期日。',
    'same stock location': '调拨要送往另一个库存地点。',
    'unknown outlet order': '该门店订单不在列表中。',
    'outlet order already sent': '该门店订单已发出。',
    'outlet order withdrawn': '该门店订单已撤回。',
    'outlet order between other stock locations': '该门店订单属于其他库存地点。',
    'stock item not on that order line': '有库存品项不在该订单行上。',
    'more than on hand': '数量超过此处的现有库存。',
    'unknown transfer': '该调拨不在列表中。',
    'transfer already received': '该调拨已接收。',
    'transfer withdrawn': '该调拨已撤回。',
    'not the receiving stock location': '该调拨是送往另一个库存地点的。',
    'not a line of the transfer': '有一行不在该调拨上。',
    'no gps reading': '这部手机读取不到位置。请为此页面开启定位后再试。',
    'away from stock location': '这部手机离它的库存地点太远，或读取的位置不够准确或不是最新的，无法在此记录。请走近一些，或靠近窗边，再试。',
    'unknown waste reason': '这个原因不在列表上，请另选。',
  },
  receive: {
    title: '接收调拨',
    step: '到达此库存地点',
    pick: '正在送往此处',
    none: '没有正在送往此处的调拨。',
    from: (from, day) => `来自 ${from}，${day} 发出`,
    sent: (count) => `已发 ${count}`,
    received: '已收到',
    record: '记录收到的数量',
    recorded: '调拨已接收',
    recordedLead: (from) => `来自 ${from} 的货物已计入此处库存。`,
  },
  waste: {
    title: '记录报废',
    step: '在此丢弃',
    item: '丢弃的物品',
    change: '另选',
    weight: '秤上的重量',
    reason: '原因',
    photos: '秤上的照片',
    photosLead: '把它放在秤上，拍一张能看到重量的照片。',
    takePhoto: '拍照',
    takeAnother: '再拍一张',
    removePhoto: '删除照片',
    sendingPhotos: '正在上传照片…',
    photoFailed: '有一张照片没有上传成功，请重拍。',
    needsItem: '请选择丢弃的物品。',
    needsReason: '请选择丢弃的原因。',
    needsPhoto: '请至少拍一张它在秤上的照片。',
    record: '记录报废',
    recorded: '报废已记录',
    recordedLead: (item, quantity) => `${item}，${quantity}，已从此处库存扣除。经理会根据照片签核。`,
    recent: '此处最近的记录',
    none: '此处还没有记录。',
    entry: (quantity, reason, time) => `${quantity} · ${reason} · ${time}`,
    signedOff: '已签核',
    waiting: '待签核',
  },
};

const ms: StockStationWmsStrings = {
  home: {
    title: 'Telefon stok',
    lead: 'Apa yang masuk atau keluar di lokasi stok ini',
    supplierDelivery: 'Rekod penghantaran pembekal',
    sendTransfer: 'Hantar pindahan',
    receiveTransfer: 'Terima pindahan',
    waste: 'Rekod bahan buangan',
  },
  common: {
    back: 'Kembali',
    loading: 'Memuatkan…',
    loadFailed: 'Ini tidak dapat dimuatkan. Cuba lagi.',
    retry: 'Cuba lagi',
    recording: 'Merekod…',
    failed: 'Ini tidak direkodkan. Cuba lagi.',
    noConnection: 'Tiada sambungan, jadi ini belum direkodkan. Cuba lagi apabila telefon kembali dalam talian.',
    findStockItem: 'Cari barang stok',
    noMatch: 'Tiada barang stok yang sepadan.',
    quantity: 'Kuantiti',
    packs: 'Dikira dalam',
    inBaseUnits: 'Unit',
    remove: 'Buang',
    linesTitle: 'Dikira setakat ini',
    noLines: 'Cari barang stok di atas untuk menambahnya.',
    needsLines: 'Tambah sekurang-kurangnya satu barang stok.',
    needsQuantity: 'Masukkan kuantiti melebihi sifar pada setiap baris.',
    another: 'Rekod satu lagi',
    onHand: (count) => `${count} dalam tangan`,
    baseUnit: { gram: 'g', millilitre: 'ml', piece: 'biji' },
  },
  delivery: {
    title: 'Penghantaran pembekal',
    step: 'Dikira di pintu',
    supplier: 'Pembekal',
    findSupplier: 'Cari pembekal',
    document: 'Dokumen',
    documentKind: { invoice: 'Invois', 'delivery order': 'Pesanan penghantaran', other: 'Lain-lain' },
    documentNumber: 'Nombor dokumen',
    cost: 'Kos sebelum cukai',
    lot: 'Lot',
    expiry: 'Tarikh luput (YYYY-MM-DD)',
    needsSupplier: 'Pilih pembekal.',
    needsDocument: 'Pilih dokumen dan masukkan nombornya seperti dicetak.',
    needsCost: 'Masukkan kos sebelum cukai pada setiap baris seperti dalam dokumen.',
    needsLot: 'Masukkan lot dan tarikh luput bagi setiap barang stok yang menyimpannya.',
    record: 'Rekod penghantaran',
    recorded: 'Penghantaran direkodkan',
    recordedLead: (supplier, lines) => `${supplier}: ${String(lines)} baris ditambah ke stok dalam tangan di sini.`,
  },
  send: {
    title: 'Hantar pindahan',
    step: 'Keluar dari lokasi stok ini',
    to: 'Hantar ke',
    needsTo: 'Pilih destinasinya.',
    nothingOnHand: 'Tiada stok dalam tangan di sini untuk dihantar.',
    record: 'Hantar pindahan',
    recorded: 'Pindahan dihantar',
    recordedLead: (to, lines) => `${String(lines)} baris dalam perjalanan ke ${to}.`,
  },
  refused: {
    'another stock location': 'Telefon ini merekod untuk lokasi stoknya sendiri sahaja.',
    'unknown stock location': 'Lokasi stok itu tiada dalam senarai.',
    'stock location ended': 'Lokasi stok itu tidak digunakan lagi.',
    'unknown supplier': 'Pembekal itu tiada dalam senarai.',
    'supplier ended': 'Pembekal itu tidak digunakan lagi.',
    'supplier document needed': 'Pilih dokumen dan masukkan nombornya.',
    'document number already recorded': 'Dokumen pembekal ini sudah direkod.',
    'day in the future': 'Tarikh tidak boleh pada masa hadapan.',
    'day before opening balance': 'Baki pembukaan lokasi stok ini belum direkod. Minta pengurus merekodnya di pusat kawalan.',
    'stock month closed': 'Bulan stok itu sudah ditutup.',
    'no legal entity': 'Lokasi stok ini belum ada syarikat. Minta pemilik menetapkannya di pusat kawalan.',
    'unknown stock item': 'Ada item stok yang tiada dalam senarai.',
    'stock item ended': 'Ada item stok yang tidak digunakan lagi.',
    'quantity of zero': 'Masukkan kuantiti lebih daripada sifar pada setiap baris.',
    'cost or pack on nothing taken in': 'Baris tanpa barang diterima tidak ada kos atau pek.',
    'unknown pack': 'Ada item stok yang tidak datang dalam pek itu.',
    'unit price does not match cost': 'Kos satu baris tidak sepadan dengan harga seunitnya.',
    'lot and expiry needed': 'Masukkan lot dan tarikh luput bagi setiap item stok yang menyimpannya.',
    'lot and expiry not kept': 'Ada item stok yang tidak menyimpan lot atau tarikh luput.',
    'same stock location': 'Pindahan pergi ke lokasi stok lain.',
    'unknown outlet order': 'Pesanan cawangan itu tiada dalam senarai.',
    'outlet order already sent': 'Pesanan cawangan itu sudah dihantar.',
    'outlet order withdrawn': 'Pesanan cawangan itu sudah ditarik balik.',
    'outlet order between other stock locations': 'Pesanan cawangan itu antara lokasi stok lain.',
    'stock item not on that order line': 'Ada item stok yang tiada pada baris pesanan itu.',
    'more than on hand': 'Itu lebih daripada stok yang ada di sini.',
    'unknown transfer': 'Pindahan itu tiada dalam senarai.',
    'transfer already received': 'Pindahan itu sudah diterima.',
    'transfer withdrawn': 'Pindahan itu sudah ditarik balik.',
    'not the receiving stock location': 'Pindahan itu pergi ke lokasi stok lain.',
    'not a line of the transfer': 'Ada baris yang tiada pada pindahan itu.',
    'no gps reading': 'Telefon ini tidak dapat membaca lokasinya. Hidupkan lokasi untuk halaman ini dan cuba lagi.',
    'away from stock location': 'Telefon ini terlalu jauh dari lokasi stoknya, atau tidak dapat membaca lokasinya dengan cukup tepat atau cukup baru, untuk merekod di sini. Pergi lebih dekat, atau berdiri dekat tingkap, dan cuba lagi.',
    'unknown waste reason': 'Sebab itu tiada dalam senarai. Pilih yang lain.',
  },
  receive: {
    title: 'Terima pindahan',
    step: 'Tiba di lokasi stok ini',
    pick: 'Dalam perjalanan ke sini',
    none: 'Tiada apa-apa dalam perjalanan ke sini.',
    from: (from, day) => `Dari ${from}, dihantar ${day}`,
    sent: (count) => `${count} dihantar`,
    received: 'Diterima',
    record: 'Rekod apa yang tiba',
    recorded: 'Pindahan diterima',
    recordedLead: (from) => `Apa yang tiba dari ${from} kini dalam tangan di sini.`,
  },
  waste: {
    title: 'Rekod bahan buangan',
    step: 'Dibuang di sini',
    item: 'Apa yang dibuang',
    change: 'Pilih yang lain',
    weight: 'Berat di atas penimbang',
    reason: 'Sebab',
    photos: 'Foto di atas penimbang',
    photosLead: 'Letakkan di atas penimbang dan ambil foto yang menunjukkan beratnya.',
    takePhoto: 'Ambil foto',
    takeAnother: 'Ambil foto lagi',
    removePhoto: 'Buang foto',
    sendingPhotos: 'Menghantar foto…',
    photoFailed: 'Satu foto tidak dihantar. Ambil semula.',
    needsItem: 'Pilih apa yang dibuang.',
    needsReason: 'Pilih sebab ia dibuang.',
    needsPhoto: 'Ambil sekurang-kurangnya satu foto di atas penimbang.',
    record: 'Rekod bahan buangan',
    recorded: 'Bahan buangan direkod',
    recordedLead: (item, quantity) => `${item}, ${quantity}, ditolak daripada stok di sini. Pengurus akan mengesahkannya dengan foto.`,
    recent: 'Direkod di sini baru-baru ini',
    none: 'Belum ada yang direkod di sini.',
    entry: (quantity, reason, time) => `${quantity} · ${reason} · ${time}`,
    signedOff: 'Disahkan',
    waiting: 'Menunggu pengesahan',
  },
};

export const s: StockStationWmsStrings = byLocale({ en, zh, ms });
