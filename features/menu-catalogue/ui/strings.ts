import { byLocale } from '@makan/command-center/kit';
import type { LOOK_SHAPES, SELLS_OUT } from '../domain/values.ts';

/** Every word the menu's pages show, one object per locale of the same type. */
export interface MenuStrings {
  readonly menu: {
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly saveFailed: string;
    readonly ownerOnly: string;
    readonly overview: { readonly soups: string; readonly spice: string; readonly allSet: string; readonly from: string; readonly perWeight: string };
    readonly spice: {
      readonly title: string;
      readonly lead: string;
      readonly empty: string;
      readonly count: (notSaid: number) => string;
      readonly toSet: (notSaid: number) => string;
      readonly columns: { readonly item: string; readonly state: string; readonly action: string };
      readonly offers: string;
      readonly none: string;
      readonly notSet: string;
      readonly offer: string;
      readonly noSpice: string;
      readonly offerOf: (name: string) => string;
      readonly noSpiceOf: (name: string) => string;
      readonly refused: { readonly takenOff: string };
    };
    readonly price: {
      readonly title: string;
      readonly lead: string;
      readonly columns: { readonly item: string; readonly price: string; readonly action: string };
      readonly shown: (per50g: string, perBowl: string | null) => string;
      readonly change: string;
      readonly changeOf: (name: string) => string;
      readonly per50g: string;
      readonly hint: string;
      readonly perBowl: string;
      readonly perBowlHint: string;
      readonly notACharge: string;
      readonly save: string;
      readonly saving: string;
      readonly notAPrice: string;
      readonly notWhole: string;
      readonly spiceFirst: string;
      readonly takenOff: string;
      readonly editLead: string;
      readonly preview: string;
      readonly previewEmpty: string;
      readonly cancel: string;
    };
    readonly others: {
      readonly title: string;
      readonly lead: string;
      readonly empty: string;
      readonly columns: { readonly item: string; readonly kind: string; readonly price: string; readonly action: string };
      readonly kinds: { readonly 'add-on': string; readonly drink: string; readonly ingredient: string };
      readonly each: (price: string) => string;
      readonly per50g: (per50g: string, grams: number) => string;
      readonly notShown: string;
      readonly changeOf: (name: string, kind: string) => string;
      readonly priceEach: string;
      readonly notWhole: (grams: number) => string;
      readonly takenOff: string;
    };
    readonly site: {
      readonly looksTitle: string;
      readonly looksLead: string;
      readonly empty: string;
      readonly traysTitle: string;
      readonly traysLead: string;
      readonly noTrays: string;
      readonly columns: { readonly item: string; readonly look: string; readonly place: string; readonly action: string };
      readonly shapes: Readonly<Record<(typeof LOOK_SHAPES)[number], string>>;
      readonly noLook: string;
      readonly lookShown: (shape: string, colours: string) => string;
      readonly noPlace: string;
      readonly placeShown: (cabinet: string, tray: string) => string;
      readonly setLook: string;
      readonly setLookOf: (name: string) => string;
      readonly shape: string;
      readonly noShape: string;
      readonly colours: string;
      readonly coloursHint: string;
      readonly saveLook: string;
      readonly notColours: string;
      readonly place: string;
      readonly placeOf: (name: string) => string;
      readonly cabinet: string;
      readonly position: string;
      readonly placeHint: string;
      readonly savePlace: string;
      readonly notPlace: (cabinets: number) => string;
      readonly takenOff: string;
    };
  };
  readonly soldOut: {
    readonly title: string;
    readonly lead: string;
    readonly outlet: string;
    readonly testOutlet: (name: string) => string;
    readonly noOutlet: string;
    readonly empty: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly saveFailed: string;
    readonly count: (n: number) => string;
    readonly columns: { readonly item: string; readonly status: string; readonly action: string };
    readonly section: Readonly<Record<(typeof SELLS_OUT)[number], string>>;
    readonly onSale: string;
    readonly soldOut: string;
    readonly since: (when: string) => string;
    readonly markSoldOut: string;
    readonly markAvailable: string;
    readonly markSoldOutOf: (name: string) => string;
    readonly markAvailableOf: (name: string) => string;
    readonly refused: { readonly takenOff: string };
  };
}

const en: MenuStrings = {
  menu: {
    title: 'Menu',
    lead: "The group's menu, the same at every outlet.",
    loading: 'Loading the menu',
    loadFailed: 'Could not load the menu.',
    saveFailed: 'Could not save. Please try again.',
    ownerOnly: 'Only an owner or an operations manager changes the menu.',
    overview: { soups: 'Soups on the menu', spice: 'Spice level', allSet: 'All set', from: 'Soups from', perWeight: 'By weight, before any bowl charge' },
    spice: {
      title: 'Spice level',
      lead: 'Whether the kiosk asks for a spice level on a bowl of each soup.',
      empty: 'The menu has no soups yet.',
      count: (n) => (n === 0 ? 'Every soup has its spice level set.' : n === 1 ? '1 soup still needs its spice level set.' : `${String(n)} soups still need their spice level set.`),
      toSet: (n) => `${String(n)} to set`,
      columns: { item: 'Soup', state: 'Spice level', action: 'Change' },
      offers: 'Offers a spice level',
      none: 'No spice level',
      notSet: 'Spice not set',
      offer: 'Offer spice',
      noSpice: 'No spice',
      offerOf: (name) => `Offer a spice level on ${name}`,
      noSpiceOf: (name) => `No spice level on ${name}`,
      refused: { takenOff: 'This soup is no longer on the menu.' },
    },
    price: {
      title: 'Soup prices',
      lead: 'What a customer pays for each soup, per 50 g. Every kiosk shows it this way, like RM3.50/50g.',
      columns: { item: 'Soup', price: 'Price', action: 'Change' },
      shown: (per50g, perBowl) => (perBowl === null ? `${per50g}/50g` : `${per50g}/50g, plus ${perBowl} a bowl`),
      change: 'Change price',
      changeOf: (name) => `Change the price of ${name}`,
      per50g: 'Price per 50 g',
      hint: 'In ringgit, like 3.50.',
      perBowl: 'Charge per bowl',
      perBowlHint: 'Added to every bowl on top of the price by weight, in ringgit. Type 0 for none.',
      notACharge: 'Type a charge like 3.00, or 0 for none.',
      save: 'Save price',
      saving: 'Saving the price',
      notAPrice: 'Type a price above zero, like 3.50.',
      notWhole: 'That price cannot be shown per 50 g. Type a price per 50 g in whole sen.',
      spiceFirst: 'Set whether this soup offers a spice level first, above.',
      takenOff: 'This soup is no longer on the menu.',
      editLead: 'What customers pay for this soup by weight, with any charge per bowl on top.',
      preview: 'Customers see',
      previewEmpty: 'Type a price to see it here',
      cancel: 'Cancel',
    },
    others: {
      title: 'Add-on, drink and ingredient prices',
      lead: 'What a customer pays for each add-on, drink and ingredient. A weighed ingredient shows per 50 g, like RM3.50/50g.',
      empty: 'No add-ons, drinks or ingredients are on sale yet.',
      columns: { item: 'Item', kind: 'Sold as', price: 'Price', action: 'Change' },
      kinds: { 'add-on': 'Add-on', drink: 'Drink', ingredient: 'Ingredient' },
      each: (price) => `${price} each`,
      per50g: (per50g, grams) => (grams === 50 ? `${per50g}/50g` : `${per50g}/50g, in ${String(grams)} g portions`),
      notShown: 'Not whole sen',
      changeOf: (name, kind) => `Change the price of ${name} (${kind})`,
      priceEach: 'Price each',
      notWhole: (grams) => `At that price per 50 g, a ${String(grams)} g portion would cost part of a sen. Type another price.`,
      takenOff: 'This item is no longer on sale at this price.',
    },
    site: {
      looksTitle: 'Looks on the ordering site',
      looksLead: 'How the ordering site draws each item in its cabinet: a shape and up to three colours, the main one first.',
      empty: 'No items are on the ordering site yet.',
      traysTitle: 'Cabinet trays',
      traysLead: 'Where each ingredient tray sits in the ordering site cabinets, in cabinet order. A tray with no place shows after the placed ones.',
      noTrays: 'No ingredients are on the ordering site yet.',
      columns: { item: 'Item', look: 'Look', place: 'Place', action: 'Change' },
      shapes: { slice: 'Slice', ball: 'Ball', leaf: 'Leaf', stem: 'Stem', 'mushroom cap': 'Mushroom cap', ring: 'Ring', cube: 'Cube', stick: 'Stick', nest: 'Nest', dumpling: 'Dumpling', puff: 'Puff', egg: 'Egg' },
      noLook: 'No look yet',
      lookShown: (shape, colours) => `${shape}, ${colours}`,
      noPlace: 'Not in a cabinet',
      placeShown: (cabinet, tray) => `Cabinet ${cabinet}, tray ${tray}`,
      setLook: 'Set look',
      setLookOf: (name) => `Set the look of ${name}`,
      shape: 'Shape',
      noShape: 'No look',
      colours: 'Colours',
      coloursHint: 'One to three colours like #c8553d, the main one first, with a space between them.',
      saveLook: 'Save look',
      notColours: 'Type one to three colours like #c8553d, with a space between them.',
      place: 'Place tray',
      placeOf: (name) => `Place the tray of ${name}`,
      cabinet: 'Cabinet',
      position: 'Tray position',
      placeHint: 'Leave both empty to take the tray out of the cabinets.',
      savePlace: 'Save place',
      notPlace: (cabinets) => `Type a cabinet from 1 to ${String(cabinets)} and a tray position from 0 to 999.`,
      takenOff: 'This item is no longer on the ordering site.',
    },
  },
  soldOut: {
    title: 'Sold out',
    lead: "Mark an item sold out when it runs out. Every kiosk at the outlet greys it out and stops selling it within a minute while online. It stays sold out until you mark it available, also after the day closes. An order that already has it keeps it.",
    outlet: 'Outlet',
    testOutlet: (name) => `${name} (test)`,
    noOutlet: 'This group has no outlet yet. Add one in the group settings first.',
    empty: 'The menu has no soups, ingredients, add-ons or drinks yet.',
    loading: 'Loading the menu',
    loadFailed: 'Could not load the menu.',
    saveFailed: 'Could not save. Please try again.',
    count: (n) => (n === 0 ? 'Everything is on sale.' : n === 1 ? '1 item is sold out.' : `${String(n)} items are sold out.`),
    columns: { item: 'Item', status: 'Status', action: 'Action' },
    section: { base: 'Soup', ingredient: 'Ingredient', 'add-on': 'Add-on', drink: 'Drink' },
    onSale: 'On sale',
    soldOut: 'Sold out',
    since: (when) => `Since ${when}`,
    markSoldOut: 'Mark sold out',
    markAvailable: 'Mark available',
    markSoldOutOf: (name) => `Mark ${name} sold out`,
    markAvailableOf: (name) => `Mark ${name} available`,
    refused: { takenOff: 'This item is no longer on the menu.' },
  },
};

const ms: MenuStrings = {
  menu: {
    title: 'Menu',
    lead: 'Menu kumpulan, sama di setiap cawangan.',
    loading: 'Memuatkan menu',
    loadFailed: 'Menu tidak dapat dimuatkan.',
    saveFailed: 'Tidak dapat disimpan. Sila cuba lagi.',
    ownerOnly: 'Hanya pemilik atau pengurus operasi boleh menukar menu.',
    overview: { soups: 'Sup dalam menu', spice: 'Tahap pedas', allSet: 'Semua ditetapkan', from: 'Sup dari', perWeight: 'Ikut berat, sebelum caj semangkuk' },
    spice: {
      title: 'Tahap pedas',
      lead: 'Sama ada kiosk bertanya tahap pedas bagi semangkuk setiap sup.',
      empty: 'Menu belum mempunyai sup.',
      count: (n) => (n === 0 ? 'Tahap pedas setiap sup sudah ditetapkan.' : `${String(n)} sup masih perlu ditetapkan tahap pedasnya.`),
      toSet: (n) => `${String(n)} perlu ditetapkan`,
      columns: { item: 'Sup', state: 'Tahap pedas', action: 'Tukar' },
      offers: 'Ada tahap pedas',
      none: 'Tiada tahap pedas',
      notSet: 'Pedas belum ditetapkan',
      offer: 'Tawarkan pedas',
      noSpice: 'Tiada pedas',
      offerOf: (name) => `Tawarkan tahap pedas bagi ${name}`,
      noSpiceOf: (name) => `Tiada tahap pedas bagi ${name}`,
      refused: { takenOff: 'Sup ini tiada lagi dalam menu.' },
    },
    price: {
      title: 'Harga sup',
      lead: 'Harga yang pelanggan bayar untuk setiap sup, setiap 50 g. Setiap kiosk menunjukkannya begini, contohnya RM3.50/50g.',
      columns: { item: 'Sup', price: 'Harga', action: 'Tukar' },
      shown: (per50g, perBowl) => (perBowl === null ? `${per50g}/50g` : `${per50g}/50g, tambah ${perBowl} semangkuk`),
      change: 'Tukar harga',
      changeOf: (name) => `Tukar harga ${name}`,
      per50g: 'Harga setiap 50 g',
      hint: 'Dalam ringgit, contohnya 3.50.',
      perBowl: 'Caj setiap mangkuk',
      perBowlHint: 'Ditambah pada setiap mangkuk selain harga mengikut berat, dalam ringgit. Taip 0 jika tiada.',
      notACharge: 'Taip caj contohnya 3.00, atau 0 jika tiada.',
      save: 'Simpan harga',
      saving: 'Menyimpan harga',
      notAPrice: 'Taip harga lebih daripada sifar, contohnya 3.50.',
      notWhole: 'Harga itu tidak dapat ditunjukkan setiap 50 g. Taip harga setiap 50 g dalam sen genap.',
      spiceFirst: 'Tetapkan dahulu sama ada sup ini menawarkan tahap pedas, di atas.',
      takenOff: 'Sup ini tiada lagi dalam menu.',
      editLead: 'Harga yang pelanggan bayar untuk sup ini mengikut berat, dengan caj setiap mangkuk jika ada.',
      preview: 'Pelanggan melihat',
      previewEmpty: 'Taip harga untuk melihatnya di sini',
      cancel: 'Batal',
    },
    others: {
      title: 'Harga tambahan, minuman dan bahan',
      lead: 'Harga yang pelanggan bayar untuk setiap tambahan, minuman dan bahan. Bahan yang ditimbang ditunjukkan setiap 50 g, contohnya RM3.50/50g.',
      empty: 'Belum ada tambahan, minuman atau bahan yang dijual.',
      columns: { item: 'Item', kind: 'Dijual sebagai', price: 'Harga', action: 'Tukar' },
      kinds: { 'add-on': 'Tambahan', drink: 'Minuman', ingredient: 'Bahan' },
      each: (price) => `${price} setiap satu`,
      per50g: (per50g, grams) => (grams === 50 ? `${per50g}/50g` : `${per50g}/50g, dalam bahagian ${String(grams)} g`),
      notShown: 'Bukan sen genap',
      changeOf: (name, kind) => `Tukar harga ${name} (${kind})`,
      priceEach: 'Harga setiap satu',
      notWhole: (grams) => `Pada harga setiap 50 g itu, bahagian ${String(grams)} g akan berharga pecahan sen. Taip harga lain.`,
      takenOff: 'Item ini tidak lagi dijual pada harga ini.',
    },
    site: {
      looksTitle: 'Rupa di laman pesanan',
      looksLead: 'Cara laman pesanan melukis setiap item dalam kabinetnya: satu bentuk dan hingga tiga warna, warna utama dahulu.',
      empty: 'Belum ada item di laman pesanan.',
      traysTitle: 'Dulang kabinet',
      traysLead: 'Kedudukan setiap dulang bahan dalam kabinet laman pesanan, mengikut susunan kabinet. Dulang tanpa tempat ditunjukkan selepas yang sudah ditempatkan.',
      noTrays: 'Belum ada bahan di laman pesanan.',
      columns: { item: 'Item', look: 'Rupa', place: 'Tempat', action: 'Ubah' },
      shapes: { slice: 'Hirisan', ball: 'Bebola', leaf: 'Daun', stem: 'Batang', 'mushroom cap': 'Kepala cendawan', ring: 'Cincin', cube: 'Kiub', stick: 'Batang cucuk', nest: 'Sarang', dumpling: 'Ladu', puff: 'Pof', egg: 'Telur' },
      noLook: 'Belum ada rupa',
      lookShown: (shape, colours) => `${shape}, ${colours}`,
      noPlace: 'Tiada dalam kabinet',
      placeShown: (cabinet, tray) => `Kabinet ${cabinet}, dulang ${tray}`,
      setLook: 'Tetapkan rupa',
      setLookOf: (name) => `Tetapkan rupa ${name}`,
      shape: 'Bentuk',
      noShape: 'Tiada rupa',
      colours: 'Warna',
      coloursHint: 'Satu hingga tiga warna seperti #c8553d, warna utama dahulu, dipisahkan dengan ruang.',
      saveLook: 'Simpan rupa',
      notColours: 'Taip satu hingga tiga warna seperti #c8553d, dipisahkan dengan ruang.',
      place: 'Letak dulang',
      placeOf: (name) => `Letak dulang ${name}`,
      cabinet: 'Kabinet',
      position: 'Kedudukan dulang',
      placeHint: 'Biarkan kedua-duanya kosong untuk mengeluarkan dulang dari kabinet.',
      savePlace: 'Simpan tempat',
      notPlace: (cabinets) => `Taip kabinet dari 1 hingga ${String(cabinets)} dan kedudukan dulang dari 0 hingga 999.`,
      takenOff: 'Item ini tiada lagi di laman pesanan.',
    },
  },
  soldOut: {
    title: 'Habis dijual',
    lead: 'Tandakan item sebagai habis dijual apabila stoknya habis. Setiap kiosk di cawangan akan menukarnya kepada warna kelabu dan berhenti menjualnya dalam masa seminit semasa dalam talian. Item kekal habis dijual sehingga anda menandakannya tersedia, termasuk selepas hari perniagaan ditutup. Pesanan yang sudah mengandungi item tersebut akan mengekalkannya.',
    outlet: 'Cawangan',
    testOutlet: (name) => `${name} (ujian)`,
    noOutlet: 'Kumpulan ini belum mempunyai cawangan. Sila tambah cawangan dalam tetapan kumpulan terlebih dahulu.',
    empty: 'Menu belum mempunyai sup, bahan, tambahan atau minuman.',
    loading: 'Memuatkan menu',
    loadFailed: 'Menu tidak dapat dimuatkan.',
    saveFailed: 'Tidak dapat disimpan. Sila cuba lagi.',
    count: (n) => (n === 0 ? 'Semua item sedang dijual.' : `${String(n)} item habis dijual.`),
    columns: { item: 'Item', status: 'Status', action: 'Tindakan' },
    section: { base: 'Sup', ingredient: 'Bahan', 'add-on': 'Tambahan', drink: 'Minuman' },
    onSale: 'Sedang dijual',
    soldOut: 'Habis dijual',
    since: (when) => `Sejak ${when}`,
    markSoldOut: 'Tandakan habis',
    markAvailable: 'Tandakan tersedia',
    markSoldOutOf: (name) => `Tandakan ${name} habis dijual`,
    markAvailableOf: (name) => `Tandakan ${name} tersedia`,
    refused: { takenOff: 'Item ini tiada lagi dalam menu.' },
  },
};

const zh: MenuStrings = {
  menu: {
    title: '菜单',
    lead: '集团的菜单，各门店相同。',
    loading: '正在载入菜单',
    loadFailed: '无法载入菜单。',
    saveFailed: '无法保存，请重试。',
    ownerOnly: '只有东主或营运经理可以更改菜单。',
    overview: { soups: '菜单上的汤底', spice: '辣度', allSet: '全部已设定', from: '汤底价格起', perWeight: '按重量计，未含每碗附加费' },
    spice: {
      title: '辣度',
      lead: '自助点餐机是否为每种汤底询问辣度。',
      empty: '菜单尚无汤底。',
      count: (n) => (n === 0 ? '每种汤底均已设定辣度。' : `${String(n)} 种汤底仍需设定辣度。`),
      toSet: (n) => `${String(n)} 项待设定`,
      columns: { item: '汤底', state: '辣度', action: '更改' },
      offers: '提供辣度',
      none: '不提供辣度',
      notSet: '未设定辣度',
      offer: '设为提供',
      noSpice: '设为不提供',
      offerOf: (name) => `将${name}设为提供辣度`,
      noSpiceOf: (name) => `将${name}设为不提供辣度`,
      refused: { takenOff: '此汤底已不在菜单上。' },
    },
    price: {
      title: '汤底价格',
      lead: '顾客为每款汤底支付的价格，按每 50 克计。每台点餐机都这样显示，例如 RM3.50/50g。',
      columns: { item: '汤底', price: '价格', action: '修改' },
      shown: (per50g, perBowl) => (perBowl === null ? `${per50g}/50g` : `${per50g}/50g，每碗另加 ${perBowl}`),
      change: '修改价格',
      changeOf: (name) => `修改 ${name} 的价格`,
      per50g: '每 50 克价格',
      hint: '以令吉为单位，例如 3.50。',
      perBowl: '每碗附加费',
      perBowlHint: '在按重量计价之外，每碗另加的费用，以令吉为单位。没有则输入 0。',
      notACharge: '请输入附加费，例如 3.00，没有则输入 0。',
      save: '保存价格',
      saving: '正在保存价格',
      notAPrice: '请输入大于零的价格，例如 3.50。',
      notWhole: '该价格无法按每 50 克显示。请输入以整数仙计的每 50 克价格。',
      spiceFirst: '请先在上方设定此汤底是否提供辣度。',
      takenOff: '此汤底已不在菜单上。',
      editLead: '顾客按重量为此汤底支付的价格，另加每碗附加费（如有）。',
      preview: '顾客看到',
      previewEmpty: '输入价格即可在此预览',
      cancel: '取消',
    },
    others: {
      title: '加料、饮料和食材价格',
      lead: '顾客为每样加料、饮料和食材支付的价格。称重的食材按每 50 克显示，例如 RM3.50/50g。',
      empty: '目前还没有在售的加料、饮料或食材。',
      columns: { item: '品项', kind: '类别', price: '价格', action: '修改' },
      kinds: { 'add-on': '加料', drink: '饮料', ingredient: '食材' },
      each: (price) => `每份 ${price}`,
      per50g: (per50g, grams) => (grams === 50 ? `${per50g}/50g` : `${per50g}/50g，每份 ${String(grams)} 克`),
      notShown: '不是整数仙',
      changeOf: (name, kind) => `修改 ${name}（${kind}）的价格`,
      priceEach: '单价',
      notWhole: (grams) => `按这个每 50 克价格，${String(grams)} 克一份的价格会出现不足一仙的零头。请输入其他价格。`,
      takenOff: '此品项已不再以这个价格出售。',
    },
    site: {
      looksTitle: '点餐网站上的外观',
      looksLead: '点餐网站如何在柜中画出每个品项：一个形状和最多三种颜色，主色在前。',
      empty: '点餐网站上还没有品项。',
      traysTitle: '柜中托盘',
      traysLead: '每个食材托盘在点餐网站柜中的位置，按柜子顺序排列。没有位置的托盘排在已放置的之后。',
      noTrays: '点餐网站上还没有食材。',
      columns: { item: '品项', look: '外观', place: '位置', action: '更改' },
      shapes: { slice: '片', ball: '丸', leaf: '叶', stem: '茎', 'mushroom cap': '菇伞', ring: '圈', cube: '块', stick: '串', nest: '巢', dumpling: '饺', puff: '泡', egg: '蛋' },
      noLook: '还没有外观',
      lookShown: (shape, colours) => `${shape}，${colours}`,
      noPlace: '不在柜中',
      placeShown: (cabinet, tray) => `第 ${cabinet} 柜，第 ${tray} 盘`,
      setLook: '设定外观',
      setLookOf: (name) => `设定 ${name} 的外观`,
      shape: '形状',
      noShape: '无外观',
      colours: '颜色',
      coloursHint: '一至三种颜色，例如 #c8553d，主色在前，用空格分开。',
      saveLook: '保存外观',
      notColours: '请输入一至三种颜色，例如 #c8553d，用空格分开。',
      place: '放置托盘',
      placeOf: (name) => `放置 ${name} 的托盘`,
      cabinet: '柜子',
      position: '托盘位置',
      placeHint: '两项都留空即把托盘移出柜子。',
      savePlace: '保存位置',
      notPlace: (cabinets) => `请输入 1 至 ${String(cabinets)} 的柜子和 0 至 999 的托盘位置。`,
      takenOff: '此品项已不在点餐网站上。',
    },
  },
  soldOut: {
    title: '售罄',
    lead: '商品卖完时，请将其标为售罄。门店的每台自助点餐机在联网时会于一分钟内将其变灰并停止销售。商品会一直保持售罄，直到您将其标为可售，营业日结束后亦然。已包含该商品的订单将保留该商品。',
    outlet: '门店',
    testOutlet: (name) => `${name}（测试）`,
    noOutlet: '此集团尚无门店。请先在集团设置中添加门店。',
    empty: '菜单尚无汤底、食材、加料或饮品。',
    loading: '正在载入菜单',
    loadFailed: '无法载入菜单。',
    saveFailed: '无法保存，请重试。',
    count: (n) => (n === 0 ? '所有商品均可售。' : `${String(n)} 项商品已售罄。`),
    columns: { item: '商品', status: '状态', action: '操作' },
    section: { base: '汤底', ingredient: '食材', 'add-on': '加料', drink: '饮品' },
    onSale: '可售',
    soldOut: '售罄',
    since: (when) => `自 ${when}`,
    markSoldOut: '标为售罄',
    markAvailable: '标为可售',
    markSoldOutOf: (name) => `将${name}标为售罄`,
    markAvailableOf: (name) => `将${name}标为可售`,
    refused: { takenOff: '此商品已不在菜单上。' },
  },
};

export const t: MenuStrings = byLocale({ en, zh, ms });
