import { byLocale } from '@makan/command-center/kit';
import type { MenuItemSource } from '../domain/values.ts';

/** Every word the feature's pages show, one object per locale of the same type. */
export interface MenuItemListStrings {
  readonly items: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly empty: string;
    readonly none: string;
    readonly columns: { readonly name: string; readonly code: string; readonly action: string };
    readonly systems: Readonly<Record<MenuItemSource, string>>;
    readonly giveIds: string;
    readonly giveIdsOf: (name: string) => string;
    readonly optional: string;
    readonly save: string;
    readonly saving: string;
    readonly saveFailed: string;
    readonly takenOff: string;
    readonly anotherItem: string;
    readonly idTaken: (system: string, id: string, holder: string) => string;
    readonly overview: { readonly items: string; readonly feedme: string; readonly storehub: string; readonly ofAll: (all: number) => string };
    readonly listTitle: string;
    readonly listLead: string;
    readonly idsColumn: string;
    readonly code: (code: string) => string;
    readonly noCode: string;
    readonly idIn: Readonly<Record<MenuItemSource, (id: string) => string>>;
    readonly noIdIn: Readonly<Record<MenuItemSource, string>>;
    readonly editLead: string;
    readonly cancel: string;
  };
  readonly categories: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly columns: { readonly category: string; readonly ms: string; readonly zh: string; readonly items: string; readonly action: string };
    readonly name: string;
    readonly nameOf: (category: string) => string;
    readonly hint: string;
    readonly save: string;
    readonly saveFailed: string;
    readonly empty: string;
    readonly namesColumn: string;
    readonly count: (items: number) => string;
    readonly msName: (name: string) => string;
    readonly zhName: (name: string) => string;
    readonly noMs: string;
    readonly noZh: string;
  };
}

const en: MenuItemListStrings = {
  items: {
    title: 'Menu items',
    lead: 'Every menu item, with its item code and its ids in FeedMe and StoreHub, so sales from those systems find the right item.',
    loadFailed: 'Could not load the menu items.',
    empty: 'No menu items yet.',
    none: 'None',
    columns: { name: 'Item', code: 'Item code', action: 'Ids' },
    systems: { feedme: 'FeedMe id', storehub: 'StoreHub id' },
    giveIds: 'Give ids',
    giveIdsOf: (name) => `Give ${name} its FeedMe and StoreHub ids`,
    optional: 'Optional',
    save: 'Save ids',
    saving: 'Saving…',
    saveFailed: 'Could not save the ids.',
    takenOff: 'This item is no longer on the menu.',
    anotherItem: 'another item',
    idTaken: (system, id, holder) => `${holder} already has ${system} ${id}. Clear it there first.`,
    overview: { items: 'Items', feedme: 'FeedMe ids', storehub: 'StoreHub ids', ofAll: (all) => `of ${String(all)} items` },
    listTitle: 'Items and their sales ids',
    listLead: 'A sale from FeedMe or StoreHub finds its item by the id here.',
    idsColumn: 'Sales ids',
    code: (code) => `Item code ${code}`,
    noCode: 'No item code',
    idIn: { feedme: (id) => `FeedMe ${id}`, storehub: (id) => `StoreHub ${id}` },
    noIdIn: { feedme: 'No FeedMe id', storehub: 'No StoreHub id' },
    editLead: 'Type each id exactly as FeedMe or StoreHub shows it. Leave a box empty to clear that id.',
    cancel: 'Cancel',
  },
  categories: {
    title: 'Category names',
    lead: 'Each category in Malay and Chinese, so the ordering site shows it in the diner\'s language. A category with no name there shows in English.',
    loadFailed: 'Could not load the categories.',
    none: 'No item has a category yet.',
    columns: { category: 'Category', ms: 'Malay name', zh: 'Chinese name', items: 'Items', action: 'Names' },
    name: 'Name',
    nameOf: (category) => `Name ${category} in Malay and Chinese`,
    hint: 'Leave a name empty to show the English one.',
    save: 'Save names',
    saveFailed: 'Could not save the names.',
    empty: 'No item on the menu is in this category any more.',
    namesColumn: 'Names',
    count: (items) => (items === 1 ? '1 item' : `${String(items)} items`),
    msName: (name) => `Malay: ${name}`,
    zhName: (name) => `Chinese: ${name}`,
    noMs: 'No Malay name',
    noZh: 'No Chinese name',
  },
};

const zh: MenuItemListStrings = {
  items: {
    title: '菜单项目',
    lead: '菜单上的每个项目，连同项目代码及其在 FeedMe 和 StoreHub 的编号，让这些系统的销售找到正确的项目。',
    loadFailed: '无法载入菜单项目。',
    empty: '还没有菜单项目。',
    none: '无',
    columns: { name: '项目', code: '项目代码', action: '编号' },
    systems: { feedme: 'FeedMe 编号', storehub: 'StoreHub 编号' },
    giveIds: '设定编号',
    giveIdsOf: (name) => `设定 ${name} 的 FeedMe 和 StoreHub 编号`,
    optional: '可选',
    save: '保存编号',
    saving: '正在保存…',
    saveFailed: '无法保存编号。',
    takenOff: '此项目已不在菜单上。',
    anotherItem: '另一个项目',
    idTaken: (system, id, holder) => `${holder} 已经使用 ${system} ${id}，请先在那里清除。`,
    overview: { items: '项目', feedme: 'FeedMe 编号', storehub: 'StoreHub 编号', ofAll: (all) => `共 ${String(all)} 项` },
    listTitle: '项目及其销售编号',
    listLead: '来自 FeedMe 或 StoreHub 的销售凭这里的编号找到项目。',
    idsColumn: '销售编号',
    code: (code) => `项目代码 ${code}`,
    noCode: '没有项目代码',
    idIn: { feedme: (id) => `FeedMe ${id}`, storehub: (id) => `StoreHub ${id}` },
    noIdIn: { feedme: '没有 FeedMe 编号', storehub: '没有 StoreHub 编号' },
    editLead: '请按 FeedMe 或 StoreHub 显示的编号原样输入。留空即清除该编号。',
    cancel: '取消',
  },
  categories: {
    title: '类别名称',
    lead: '每个类别的马来文和中文名称，让点餐网站以顾客的语言显示。没有该语言名称的类别以英文显示。',
    loadFailed: '无法载入类别。',
    none: '还没有项目设有类别。',
    columns: { category: '类别', ms: '马来文名称', zh: '中文名称', items: '项目', action: '名称' },
    name: '命名',
    nameOf: (category) => `为 ${category} 设定马来文和中文名称`,
    hint: '名称留空即显示英文名称。',
    save: '保存名称',
    saveFailed: '无法保存名称。',
    empty: '菜单上已没有项目属于此类别。',
    namesColumn: '名称',
    count: (items) => `${String(items)} 个项目`,
    msName: (name) => `马来文：${name}`,
    zhName: (name) => `中文：${name}`,
    noMs: '没有马来文名称',
    noZh: '没有中文名称',
  },
};

const ms: MenuItemListStrings = {
  items: {
    title: 'Item menu',
    lead: 'Setiap item dalam menu, dengan kod item serta id FeedMe dan StoreHub, supaya jualan daripada sistem itu menemui item yang betul.',
    loadFailed: 'Tidak dapat memuatkan item menu.',
    empty: 'Belum ada item menu.',
    none: 'Tiada',
    columns: { name: 'Item', code: 'Kod item', action: 'Id' },
    systems: { feedme: 'Id FeedMe', storehub: 'Id StoreHub' },
    giveIds: 'Tetapkan id',
    giveIdsOf: (name) => `Tetapkan id FeedMe dan StoreHub untuk ${name}`,
    optional: 'Pilihan',
    save: 'Simpan id',
    saving: 'Menyimpan…',
    saveFailed: 'Tidak dapat menyimpan id.',
    takenOff: 'Item ini tiada lagi dalam menu.',
    anotherItem: 'item lain',
    idTaken: (system, id, holder) => `${holder} sudah memegang ${system} ${id}. Kosongkannya di sana dahulu.`,
    overview: { items: 'Item', feedme: 'Id FeedMe', storehub: 'Id StoreHub', ofAll: (all) => `daripada ${String(all)} item` },
    listTitle: 'Item dan id jualannya',
    listLead: 'Jualan daripada FeedMe atau StoreHub menemui itemnya melalui id di sini.',
    idsColumn: 'Id jualan',
    code: (code) => `Kod item ${code}`,
    noCode: 'Tiada kod item',
    idIn: { feedme: (id) => `FeedMe ${id}`, storehub: (id) => `StoreHub ${id}` },
    noIdIn: { feedme: 'Tiada id FeedMe', storehub: 'Tiada id StoreHub' },
    editLead: 'Taip setiap id tepat seperti yang ditunjukkan FeedMe atau StoreHub. Biarkan kotak kosong untuk mengosongkan id itu.',
    cancel: 'Batal',
  },
  categories: {
    title: 'Nama kategori',
    lead: 'Setiap kategori dalam bahasa Melayu dan Cina, supaya laman pesanan menunjukkannya dalam bahasa pelanggan. Kategori tanpa nama dalam bahasa itu ditunjukkan dalam bahasa Inggeris.',
    loadFailed: 'Tidak dapat memuatkan kategori.',
    none: 'Belum ada item yang mempunyai kategori.',
    columns: { category: 'Kategori', ms: 'Nama Melayu', zh: 'Nama Cina', items: 'Item', action: 'Nama' },
    name: 'Namakan',
    nameOf: (category) => `Namakan ${category} dalam bahasa Melayu dan Cina`,
    hint: 'Biarkan nama kosong untuk menunjukkan nama Inggeris.',
    save: 'Simpan nama',
    saveFailed: 'Tidak dapat menyimpan nama.',
    empty: 'Tiada lagi item dalam menu dalam kategori ini.',
    namesColumn: 'Nama',
    count: (items) => `${String(items)} item`,
    msName: (name) => `Melayu: ${name}`,
    zhName: (name) => `Cina: ${name}`,
    noMs: 'Tiada nama Melayu',
    noZh: 'Tiada nama Cina',
  },
};

export const t: MenuItemListStrings = byLocale({ en, zh, ms });
