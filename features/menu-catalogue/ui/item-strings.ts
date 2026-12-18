import { byLocale } from '@makan/command-center/kit';

/** Every word the menu item page shows, one object per locale of the same type. */
export interface ItemStrings {
  readonly title: (name: string) => string;
  readonly list: { readonly title: string; readonly lead: string; readonly edit: string; readonly editOne: (name: string) => string; readonly notOnSale: string };
  readonly add: { readonly title: string; readonly lead: string; readonly name: string; readonly hint: string; readonly submit: string; readonly adding: string; readonly needsName: string; readonly failed: string };
  readonly lead: string;
  readonly loading: string;
  readonly loadFailed: string;
  readonly notFound: string;
  readonly ownerOnly: string;
  readonly back: string;
  readonly save: string;
  readonly saving: string;
  readonly unsaved: string;
  readonly saved: string;
  readonly saveFailed: string;
  readonly changedElsewhere: string;
  readonly leave: string;
  readonly sections: {
    readonly base: string;
    readonly ingredient: string;
    readonly spice: string;
    readonly 'add-on': string;
    readonly drink: string;
  };
  readonly basics: {
    readonly title: string;
    readonly lead: string;
    readonly name: string;
    readonly kind: string;
    readonly names: string;
    readonly namesHint: string;
    readonly sellsAs: string;
    readonly sellsAsHint: string;
    readonly pickKind: string;
    readonly needsKind: string;
    readonly notOnSale: string;
  };
  readonly photo: {
    readonly title: string;
    readonly lead: string;
    readonly label: string;
    readonly hint: (minWidth: string) => string;
    readonly safe: string;
    readonly pick: string;
    readonly change: string;
    readonly remove: string;
    readonly uploading: string;
    readonly views: {
      readonly kioskBowl: string;
      readonly kioskDrink: string;
      readonly kioskCart: string;
      readonly site: string;
    };
    readonly tooSmall: (width: string, height: string, minWidth: string) => string;
    readonly unreadable: string;
    readonly wrongType: string;
    readonly failed: string;
  };
  readonly price: {
    readonly title: string;
    readonly lead: string;
    readonly per50g: string;
    readonly per50gHint: string;
    readonly perBowl: string;
    readonly perBowlHint: string;
    readonly unit: string;
    readonly unitHint: string;
    readonly portion: string;
    readonly portionGrams: string;
    readonly piece: string;
    readonly grams: string;
    readonly chillies: string;
    readonly chilliesUnit: string;
    readonly spiceAsk: string;
    readonly spiceAskHint: string;
    readonly shownAs: (shown: string) => string;
    readonly notAPrice: string;
    readonly notAnAmount: string;
    readonly chilliesRange: string;
    readonly gramsRange: string;
    readonly notWhole: string;
    readonly perOf: {
      readonly fifty: string;
      readonly bowl: string;
      readonly each: string;
      readonly portion: string;
    };
  };
  readonly options: {
    readonly title: string;
    readonly lead: string;
    readonly none: string;
    readonly groupName: string;
    readonly fewest: string;
    readonly most: string;
    readonly picks: string;
    readonly mostOfOne: string;
    readonly mostOfOneHint: string;
    readonly ofOne: string;
    readonly pickRule: (min: number, max: number) => string;
    readonly optionName: (index: number) => string;
    readonly optionPrice: (index: number) => string;
    readonly free: string;
    readonly defaultOption: string;
    readonly noDefault: string;
    readonly onlyWith: string;
    readonly onlyWithHint: string;
    readonly everyBowl: string;
    readonly noBowlItems: string;
    readonly addOption: string;
    readonly remove: string;
    readonly removeOption: (name: string) => string;
    readonly removeGroup: (name: string) => string;
    readonly add: string;
    readonly addHint: string;
    readonly useExisting: string;
    readonly makeOwn: string;
    readonly templates: {
      readonly addOns: string;
      readonly blank: string;
    };
    readonly notShownYet: string;
    readonly sharedNote: string;
    readonly needsName: string;
    readonly needsOption: string;
    readonly fewestMoreThanMost: string;
    readonly mostMoreThanOptions: string;
    readonly mostOfOneRange: string;
    readonly noPickNeededYet: string;
    readonly extraNotAnAmount: string;
  };
  readonly availability: {
    readonly title: string;
    readonly lead: string;
    readonly stations: string;
    readonly stationsHint: string;
    readonly site: string;
    readonly siteHint: string;
    readonly ingredientHint: string;
  };
}

const en: ItemStrings = {
  title: (name) => name,
  list: { title: 'Menu items', lead: 'Open an item to change its photo, price, options and where it sells, all in one place.', edit: 'Edit', editOne: (name) => `Edit ${name}`, notOnSale: 'Not on sale yet' },
  add: {
    title: 'Add a menu item',
    lead: 'Name it here, then set what it sells as, its photo, price and options on the next page.',
    name: 'Name customers read',
    hint: 'Up to 40 characters, like Fish tofu.',
    submit: 'Add and set it up',
    adding: 'Adding',
    needsName: 'Type the item name, up to 40 characters.',
    failed: 'The item could not be added. Try again.',
  },
  lead: 'Everything a customer sees about this item, in one place. Changes reach the kiosks and the ordering site when you save.',
  loading: 'Loading the item…',
  loadFailed: 'The item could not be loaded. Try again in a minute.',
  notFound: 'This item is not on the menu any more.',
  ownerOnly: 'Only an owner or an operations manager can change the menu.',
  back: 'Back to the menu',
  save: 'Save menu item',
  saving: 'Saving',
  unsaved: 'Unsaved changes',
  saved: 'Saved',
  saveFailed: 'The item could not be saved. Your changes are still here; try again.',
  changedElsewhere: 'Someone changed this price on another screen since you opened the page. Reload to see it, then save again.',
  leave: 'Leave without saving your changes to this item?',
  sections: {
    base: 'Soup',
    ingredient: 'Ingredient',
    spice: 'Spice level',
    'add-on': 'Add-on',
    drink: 'Drink',
  },
  basics: {
    title: 'Basics',
    lead: 'The name customers read and where the item sits on the menu.',
    name: 'Name',
    kind: 'Kind of item',
    names: 'Malay and Chinese names',
    namesHint: 'Set on the Menu items page, with the PLU code.',
    sellsAs: 'Sells as',
    sellsAsHint: 'Choose once: an item keeps the kind it first sells as.',
    pickKind: 'Choose a kind',
    needsKind: 'Choose what this item sells as.',
    notOnSale: 'This item is not on sale yet. Choose what it sells as, give it a price and save to put it on the menu.',
  },
  photo: {
    title: 'Photo',
    lead: 'One photo, cut to fit every screen. Keep the food inside the dotted frame: every screen shows that part.',
    label: 'Item photo',
    hint: (minWidth) => `A landscape photo at least ${minWidth} px wide. Any shape works: we trim it to 3:2 from the centre.`,
    safe: 'Every screen shows this part',
    pick: 'Choose a photo',
    change: 'Change photo',
    remove: 'Remove photo',
    uploading: 'Uploading the photo',
    views: {
      kioskBowl: 'Kiosk soup tile',
      kioskDrink: 'Kiosk drink tile',
      kioskCart: 'Kiosk cart',
      site: 'Ordering site',
    },
    tooSmall: (width, height, minWidth) => `This photo is ${width} × ${height} px. Choose one at least ${minWidth} px wide so it stays sharp on the kiosk.`,
    unreadable: 'This file could not be read as a photo. Choose a JPEG or PNG.',
    wrongType: 'Choose a JPEG or PNG photo.',
    failed: 'The photo could not be uploaded. Try again.',
  },
  price: {
    title: 'Price',
    lead: 'What a customer pays, shown the way they read it.',
    per50g: 'Price per 50 g',
    per50gHint: 'Customers see every soup per 50 g, like RM3.50/50g.',
    perBowl: 'Added to every bowl',
    perBowlHint: 'Most soups add nothing. The dry stir-fry adds its cooking.',
    unit: 'Price',
    unitHint: 'What one costs.',
    portion: 'Price per portion',
    portionGrams: 'Portion',
    piece: 'Price per piece',
    grams: 'g',
    chillies: 'Chillies on the tile',
    chilliesUnit: 'of 5',
    spiceAsk: 'The kiosk asks for a spice level on this soup',
    spiceAskHint: 'Turn this off for a soup that is never spicy.',
    shownAs: (shown) => `Customers see: ${shown}`,
    notAPrice: 'Type a price above zero, like 3.50.',
    notAnAmount: 'Type an amount, like 3.50, or 0.',
    chilliesRange: 'Type a whole number from 0 to 5.',
    gramsRange: 'Type the portion in whole grams, from 1 to 10,000.',
    notWhole: 'That price cannot be shown per 50 g. Type it in whole sen.',
    perOf: {
      fifty: '/50g',
      bowl: 'a bowl',
      each: 'each',
      portion: 'a portion',
    },
  },
  options: {
    title: 'Options',
    lead: "Choices a customer makes for this item, like add-ons. Name each group yourself and say how many they pick. A soup's spice level is set under Price.",
    none: 'No options yet. Customers order this item as it is.',
    groupName: 'Group name',
    fewest: 'Fewest picks',
    most: 'Most picks',
    picks: 'picks',
    mostOfOne: 'Most of one option',
    mostOfOneHint: 'Set 2 to let a customer take two of the same, like two scrambled eggs. Set 1 for a pick-one choice, like boiled or fried.',
    ofOne: 'each',
    pickRule: (min, max) => (min === max ? `Customers pick exactly ${String(min)}.` : min === 0 ? `Customers pick up to ${String(max)}, or none.` : `Customers pick ${String(min)} to ${String(max)}.`),
    optionName: (index) => `Option ${String(index + 1)}`,
    optionPrice: (index) => `Option ${String(index + 1)} extra`,
    free: 'Leave at 0 for no extra charge.',
    defaultOption: 'Picked for the customer at first',
    noDefault: 'Nothing picked',
    onlyWith: 'Ask only when the bowl has',
    onlyWithHint: 'Online orders ask only when the customer picked this ingredient. The kiosk weighs the bowl and cannot see inside it, so it asks everyone and says the choice is only for bowls with it.',
    everyBowl: 'Every bowl',
    noBowlItems: 'No ingredient is on sale online yet, so every bowl is asked.',
    addOption: 'Add an option',
    remove: 'Remove',
    removeOption: (name) => `Remove ${name}`,
    removeGroup: (name) => `Remove ${name} from this item`,
    add: 'Add an option group',
    addHint: 'Start from Add-ons, made from your add-on items, or make your own group. You can rename and change anything.',
    useExisting: 'Or use a group you already made',
    makeOwn: 'Make your own group',
    templates: {
      addOns: 'Add-ons',
      blank: 'New group',
    },
    notShownYet: 'Every group stays optional for now: Fewest picks is 0.',
    sharedNote: 'This group is shared: a change here changes it on every item that uses it.',
    needsName: 'Give this group a name, like Add-ons.',
    needsOption: 'Name every option, or remove the empty one.',
    fewestMoreThanMost: 'Fewest picks cannot be more than most picks.',
    mostMoreThanOptions: 'Most picks cannot be more than the options in the group times Most of one option.',
    mostOfOneRange: 'Type a whole number from 1 to 20.',
    noPickNeededYet: 'Set this to 0 for now. A group that needs a pick is not supported yet.',
    extraNotAnAmount: 'Type the extra charge, like 3.00, or 0 for none.',
  },
  availability: {
    title: 'Where it sells',
    lead: 'The places customers can order this item.',
    stations: 'Kiosk and counter',
    stationsHint: 'Every soup, spice level, add-on and drink sells at the kiosk and the counter.',
    site: 'Ordering site',
    siteHint: 'Customers can order it online for pickup.',
    ingredientHint: 'Ingredients are weighed at the kiosk, so they are listed here for the ordering site only.',
  },
};

const ms: ItemStrings = {
  title: (name) => name,
  list: { title: 'Item menu', lead: 'Buka item untuk menukar foto, harga, pilihan dan tempat ia dijual, semuanya di satu tempat.', edit: 'Ubah', editOne: (name) => `Ubah ${name}`, notOnSale: 'Belum dijual' },
  add: {
    title: 'Tambah item menu',
    lead: 'Namakan di sini, kemudian tetapkan jenis, foto, harga dan pilihannya di halaman seterusnya.',
    name: 'Nama yang pelanggan baca',
    hint: 'Sehingga 40 aksara, seperti Tauhu ikan.',
    submit: 'Tambah dan sediakan',
    adding: 'Menambah',
    needsName: 'Taip nama item, sehingga 40 aksara.',
    failed: 'Item tidak dapat ditambah. Cuba lagi.',
  },
  lead: 'Semua yang pelanggan lihat tentang item ini, di satu tempat. Perubahan sampai ke kiosk dan laman pesanan bila anda simpan.',
  loading: 'Memuatkan item…',
  loadFailed: 'Item tidak dapat dimuatkan. Cuba lagi sebentar.',
  notFound: 'Item ini tiada lagi dalam menu.',
  ownerOnly: 'Hanya pemilik atau pengurus operasi boleh mengubah menu.',
  back: 'Kembali ke menu',
  save: 'Simpan item menu',
  saving: 'Menyimpan',
  unsaved: 'Perubahan belum disimpan',
  saved: 'Disimpan',
  saveFailed: 'Item tidak dapat disimpan. Perubahan anda masih ada; cuba lagi.',
  changedElsewhere: 'Seseorang telah mengubah harga ini di skrin lain sejak anda membuka halaman ini. Muat semula untuk melihatnya, kemudian simpan semula.',
  leave: 'Keluar tanpa menyimpan perubahan pada item ini?',
  sections: {
    base: 'Sup',
    ingredient: 'Bahan',
    spice: 'Tahap pedas',
    'add-on': 'Tambahan',
    drink: 'Minuman',
  },
  basics: {
    title: 'Asas',
    lead: 'Nama yang pelanggan baca dan tempat item dalam menu.',
    name: 'Nama',
    kind: 'Jenis item',
    names: 'Nama Melayu dan Cina',
    namesHint: 'Ditetapkan di halaman Item menu, bersama kod PLU.',
    sellsAs: 'Dijual sebagai',
    sellsAsHint: 'Pilih sekali: item kekal dengan jenis yang mula dijual.',
    pickKind: 'Pilih jenis',
    needsKind: 'Pilih item ini dijual sebagai apa.',
    notOnSale: 'Item ini belum dijual. Pilih jenisnya, beri harga dan simpan untuk meletakkannya dalam menu.',
  },
  photo: {
    title: 'Foto',
    lead: 'Satu foto, dipotong untuk setiap skrin. Pastikan makanan dalam bingkai bertitik: setiap skrin menunjukkan bahagian itu.',
    label: 'Foto item',
    hint: (minWidth) => `Foto melintang sekurang-kurangnya ${minWidth} px lebar. Apa-apa bentuk boleh: kami potong kepada 3:2 dari tengah.`,
    safe: 'Setiap skrin menunjukkan bahagian ini',
    pick: 'Pilih foto',
    change: 'Tukar foto',
    remove: 'Buang foto',
    uploading: 'Memuat naik foto',
    views: {
      kioskBowl: 'Jubin sup kiosk',
      kioskDrink: 'Jubin minuman kiosk',
      kioskCart: 'Troli kiosk',
      site: 'Laman pesanan',
    },
    tooSmall: (width, height, minWidth) => `Foto ini ${width} × ${height} px. Pilih yang sekurang-kurangnya ${minWidth} px lebar supaya jelas di kiosk.`,
    unreadable: 'Fail ini tidak dapat dibaca sebagai foto. Pilih JPEG atau PNG.',
    wrongType: 'Pilih foto JPEG atau PNG.',
    failed: 'Foto tidak dapat dimuat naik. Cuba lagi.',
  },
  price: {
    title: 'Harga',
    lead: 'Apa yang pelanggan bayar, seperti yang mereka baca.',
    per50g: 'Harga setiap 50 g',
    per50gHint: 'Pelanggan melihat setiap sup per 50 g, seperti RM3.50/50g.',
    perBowl: 'Ditambah pada setiap mangkuk',
    perBowlHint: 'Kebanyakan sup tidak menambah apa-apa.',
    unit: 'Harga',
    unitHint: 'Harga satu.',
    portion: 'Harga setiap hidangan',
    portionGrams: 'Hidangan',
    piece: 'Harga setiap biji',
    grams: 'g',
    chillies: 'Cili pada jubin',
    chilliesUnit: 'daripada 5',
    spiceAsk: 'Kiosk bertanya tahap pedas untuk sup ini',
    spiceAskHint: 'Matikan untuk sup yang tidak pernah pedas.',
    shownAs: (shown) => `Pelanggan melihat: ${shown}`,
    notAPrice: 'Taip harga lebih daripada sifar, seperti 3.50.',
    notAnAmount: 'Taip jumlah, seperti 3.50, atau 0.',
    chilliesRange: 'Taip nombor bulat dari 0 hingga 5.',
    gramsRange: 'Taip hidangan dalam gram penuh, dari 1 hingga 10,000.',
    notWhole: 'Harga itu tidak dapat ditunjukkan per 50 g. Taip dalam sen penuh.',
    perOf: {
      fifty: '/50g',
      bowl: 'semangkuk',
      each: 'sebiji',
      portion: 'sehidang',
    },
  },
  options: {
    title: 'Pilihan',
    lead: 'Pilihan pelanggan untuk item ini, seperti tambahan. Namakan setiap kumpulan sendiri dan nyatakan berapa yang dipilih. Tahap pedas sup ditetapkan di bawah Harga.',
    none: 'Belum ada pilihan. Pelanggan memesan item ini seadanya.',
    groupName: 'Nama kumpulan',
    fewest: 'Pilihan paling sedikit',
    most: 'Pilihan paling banyak',
    picks: 'pilihan',
    mostOfOne: 'Paling banyak satu pilihan',
    mostOfOneHint: 'Tetapkan 2 supaya pelanggan boleh ambil dua yang sama, seperti dua telur hancur. Tetapkan 1 untuk pilih satu sahaja, seperti rebus atau goreng.',
    ofOne: 'setiap satu',
    pickRule: (min, max) => (min === max ? `Pelanggan memilih tepat ${String(min)}.` : min === 0 ? `Pelanggan memilih sehingga ${String(max)}, atau tiada.` : `Pelanggan memilih ${String(min)} hingga ${String(max)}.`),
    optionName: (index) => `Pilihan ${String(index + 1)}`,
    optionPrice: (index) => `Tambahan pilihan ${String(index + 1)}`,
    free: 'Biarkan 0 jika tiada caj tambahan.',
    defaultOption: 'Dipilih untuk pelanggan pada mulanya',
    noDefault: 'Tiada yang dipilih',
    onlyWith: 'Tanya hanya bila mangkuk ada',
    onlyWithHint: 'Pesanan dalam talian bertanya hanya bila pelanggan memilih bahan ini. Kiosk menimbang mangkuk dan tidak nampak isinya, jadi ia bertanya semua orang dan menyatakan pilihan ini hanya untuk mangkuk yang ada bahan itu.',
    everyBowl: 'Semua mangkuk',
    noBowlItems: 'Belum ada bahan dijual dalam talian, jadi semua mangkuk ditanya.',
    addOption: 'Tambah pilihan',
    remove: 'Buang',
    removeOption: (name) => `Buang ${name}`,
    removeGroup: (name) => `Buang ${name} daripada item ini`,
    add: 'Tambah kumpulan pilihan',
    addHint: 'Mula dari Tambahan, dibuat daripada item tambahan anda, atau buat kumpulan sendiri. Anda boleh tukar nama dan ubah apa-apa.',
    useExisting: 'Atau guna kumpulan yang sudah dibuat',
    makeOwn: 'Buat kumpulan sendiri',
    templates: {
      addOns: 'Tambahan',
      blank: 'Kumpulan baharu',
    },
    notShownYet: 'Setiap kumpulan kekal pilihan buat masa ini: paling sedikit 0.',
    sharedNote: 'Kumpulan ini dikongsi: perubahan di sini mengubahnya pada setiap item yang menggunakannya.',
    needsName: 'Beri kumpulan ini nama, seperti Tambahan.',
    needsOption: 'Namakan setiap pilihan, atau buang yang kosong.',
    fewestMoreThanMost: 'Pilihan paling sedikit tidak boleh melebihi paling banyak.',
    mostMoreThanOptions: 'Pilihan paling banyak tidak boleh melebihi bilangan pilihan darab paling banyak satu pilihan.',
    mostOfOneRange: 'Taip nombor bulat dari 1 hingga 20.',
    noPickNeededYet: 'Tetapkan 0 buat masa ini. Kumpulan yang mesti dipilih belum disokong.',
    extraNotAnAmount: 'Taip caj tambahan, seperti 3.00, atau 0 jika tiada.',
  },
  availability: {
    title: 'Tempat dijual',
    lead: 'Tempat pelanggan boleh memesan item ini.',
    stations: 'Kiosk dan kaunter',
    stationsHint: 'Setiap sup, tahap pedas, tambahan dan minuman dijual di kiosk dan kaunter.',
    site: 'Laman pesanan',
    siteHint: 'Pelanggan boleh memesan dalam talian untuk diambil.',
    ingredientHint: 'Bahan ditimbang di kiosk, jadi ia disenaraikan di sini untuk laman pesanan sahaja.',
  },
};

const zh: ItemStrings = {
  title: (name) => name,
  list: { title: '菜单品项', lead: '打开品项，在同一处修改照片、价格、选项和销售渠道。', edit: '编辑', editOne: (name) => `编辑 ${name}`, notOnSale: '尚未上架' },
  add: {
    title: '添加菜单餐品',
    lead: '先在这里命名，再到下一页设定销售类别、照片、价格和选项。',
    name: '顾客看到的名称',
    hint: '最多 40 个字，例如鱼豆腐。',
    submit: '添加并设置',
    adding: '正在添加',
    needsName: '请输入餐品名称，最多 40 个字。',
    failed: '无法添加餐品，请再试一次。',
  },
  lead: '顾客看到的这项餐品的一切，都在这里。保存后，改动会同步到自助点餐机和网上点餐。',
  loading: '正在加载餐品…',
  loadFailed: '无法加载餐品，请稍后再试。',
  notFound: '这项餐品已不在菜单上。',
  ownerOnly: '只有店主或营运经理可以修改菜单。',
  back: '返回菜单',
  save: '保存餐品',
  saving: '正在保存',
  unsaved: '有未保存的改动',
  saved: '已保存',
  saveFailed: '无法保存餐品。您的改动仍在，请再试一次。',
  changedElsewhere: '自您打开此页面后，有人已在另一个屏幕上更改了这个价格。请重新加载查看，然后再保存。',
  leave: '不保存这项餐品的改动就离开？',
  sections: {
    base: '汤底',
    ingredient: '食材',
    spice: '辣度',
    'add-on': '加料',
    drink: '饮料',
  },
  basics: {
    title: '基本信息',
    lead: '顾客看到的名称，以及它在菜单上的位置。',
    name: '名称',
    kind: '餐品类别',
    names: '马来文和中文名称',
    namesHint: '在“菜单餐品”页面与 PLU 代码一起设置。',
    sellsAs: '销售类别',
    sellsAsHint: '只能选一次：餐品会一直保持第一次销售时的类别。',
    pickKind: '选择类别',
    needsKind: '请选择这项餐品的销售类别。',
    notOnSale: '这项餐品还没有上架。选择销售类别、设定价格并保存，即可放上菜单。',
  },
  photo: {
    title: '照片',
    lead: '一张照片，自动裁切以适合每个屏幕。请把食物放在虚线框内：每个屏幕都会显示这部分。',
    label: '餐品照片',
    hint: (minWidth) => `横向照片，宽度至少 ${minWidth} 像素。任何比例都可以：我们会从中间裁成 3:2。`,
    safe: '每个屏幕都会显示这部分',
    pick: '选择照片',
    change: '更换照片',
    remove: '移除照片',
    uploading: '正在上传照片',
    views: {
      kioskBowl: '点餐机汤底卡片',
      kioskDrink: '点餐机饮料卡片',
      kioskCart: '点餐机购物车',
      site: '网上点餐',
    },
    tooSmall: (width, height, minWidth) => `这张照片是 ${width} × ${height} 像素。请选择宽度至少 ${minWidth} 像素的照片，在点餐机上才清晰。`,
    unreadable: '无法读取这个文件。请选择 JPEG 或 PNG 照片。',
    wrongType: '请选择 JPEG 或 PNG 照片。',
    failed: '照片上传失败，请再试一次。',
  },
  price: {
    title: '价格',
    lead: '顾客付的价钱，按顾客看到的方式显示。',
    per50g: '每 50 克价格',
    per50gHint: '顾客看到的汤底价格都是每 50 克，例如 RM3.50/50g。',
    perBowl: '每碗另加',
    perBowlHint: '大多数汤底不另加。',
    unit: '价格',
    unitHint: '每份的价格。',
    portion: '每份价格',
    portionGrams: '每份',
    piece: '每粒价格',
    grams: '克',
    chillies: '卡片上的辣椒',
    chilliesUnit: '（满分 5）',
    spiceAsk: '点餐机为这款汤底询问辣度',
    spiceAskHint: '不辣的汤底请关闭。',
    shownAs: (shown) => `顾客看到：${shown}`,
    notAPrice: '请输入大于零的价格，例如 3.50。',
    notAnAmount: '请输入金额，例如 3.50，或 0。',
    chilliesRange: '请输入 0 到 5 的整数。',
    gramsRange: '请以整数克输入每份，1 到 10,000 克。',
    notWhole: '这个价格无法按每 50 克显示，请输入整数仙。',
    perOf: { fifty: '/50g', bowl: '每碗', each: '每个', portion: '每份' },
  },
  options: {
    title: '选项',
    lead: '顾客为这项餐品做的选择，例如加料。每组由您命名，并说明可以选几个。汤底的辣度在“价格”里设置。',
    none: '还没有选项，顾客按原样点这项餐品。',
    groupName: '组名',
    fewest: '最少选',
    most: '最多选',
    picks: '个',
    mostOfOne: '同一选项最多',
    mostOfOneHint: '设为 2，顾客可以要两份同样的，例如两份炒蛋。设为 1 则只能选一个，例如水煮或油炸。',
    ofOne: '每项',
    pickRule: (min, max) => (min === max ? `顾客选 ${String(min)} 个。` : min === 0 ? `顾客最多选 ${String(max)} 个，也可不选。` : `顾客选 ${String(min)} 到 ${String(max)} 个。`),
    optionName: (index) => `选项 ${String(index + 1)}`,
    optionPrice: (index) => `选项 ${String(index + 1)} 加价`,
    free: '不加价请保留 0。',
    defaultOption: '默认为顾客选好',
    noDefault: '不预选',
    onlyWith: '仅当碗里有此食材时询问',
    onlyWithHint: '网上订单只在顾客选了这个食材时询问。点餐机称重时看不到碗里的食材，所以会询问所有人，并注明此选项只适用于有该食材的碗。',
    everyBowl: '所有碗',
    noBowlItems: '还没有在网上销售的食材，所以每碗都会询问。',
    addOption: '添加选项',
    remove: '移除',
    removeOption: (name) => `移除 ${name}`,
    removeGroup: (name) => `从这项餐品移除 ${name}`,
    add: '添加选项组',
    addHint: '从用加料餐品建成的“加料”开始，或自建一组。名称和内容都可以修改。',
    useExisting: '或使用已建立的组',
    makeOwn: '自建选项组',
    templates: {
      addOns: '加料',
      blank: '新选项组',
    },
    notShownYet: '目前每组都是可选的：最少选为 0。',
    sharedNote: '这个组是共用的：在这里修改，会改到所有使用它的餐品。',
    needsName: '请为这个组命名，例如加料。',
    needsOption: '请为每个选项命名，或移除空白的选项。',
    fewestMoreThanMost: '最少选不能多于最多选。',
    mostMoreThanOptions: '最多选不能多于组内选项数乘以同一选项最多。',
    mostOfOneRange: '请输入 1 到 20 的整数。',
    noPickNeededYet: '暂时请设为 0。目前还不支持必选的组。',
    extraNotAnAmount: '请输入加价，例如 3.00，没有加价请输入 0。',
  },
  availability: {
    title: '销售渠道',
    lead: '顾客可以在哪里点这项餐品。',
    stations: '点餐机和柜台',
    stationsHint: '所有汤底、辣度、加料和饮料都在点餐机和柜台出售。',
    site: '网上点餐',
    siteHint: '顾客可以在网上点餐自取。',
    ingredientHint: '食材在点餐机称重，所以这里只列出网上点餐。',
  },
};

export const ti: ItemStrings = byLocale({ en, zh, ms });
