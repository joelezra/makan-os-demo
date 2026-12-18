import { byLocale, type SignedIn } from '@makan/command-center/kit';

type Role = SignedIn['role'] | 'cashier';

/** What a staff command, or adding an account, refuses that the Staff page says in its own words. */
export type StaffRefusal =
  | 'owner only'
  | 'unknown account'
  | 'account ended'
  | 'last owner'
  | 'no outlets'
  | 'unknown outlet'
  | 'no stock locations'
  | 'not an outlet manager'
  | 'not a warehouse manager'
  | 'email taken';

/** Every word the Staff page shows, one object per locale of the same type. */
export interface StaffStrings {
  readonly page: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly columns: { readonly account: string; readonly role: string; readonly holds: string; readonly status: string };
    readonly emailsFailed: string;
    readonly you: string;
    readonly yours: (email: string) => string;
    /** An account as the list names it while the page reads no emails: its role and the end of its id. */
    readonly account: (end: string) => string;
    readonly active: string;
    readonly ended: string;
    readonly everyOutlet: string;
    readonly roles: { readonly [R in Role]: string };
    /** A picker's own word when no feature offers that role anything yet. */
    readonly holdsOf: { readonly 'outlet-manager': string; readonly 'warehouse-manager': string };
    readonly nothingToPick: { readonly 'outlet-manager': string; readonly 'warehouse-manager': string };
    readonly pickOne: string;
    readonly couldNotRead: (label: string) => string;
    readonly add: string;
    readonly addLead: string;
    readonly email: string;
    readonly password: string;
    readonly passwordHint: string;
    readonly role: string;
    readonly added: string;
    readonly change: string;
    readonly changeLead: string;
    readonly saved: string;
    readonly save: string;
    readonly saving: string;
    readonly end: string;
    readonly endAsk: string;
    readonly keep: string;
    readonly ending: string;
    readonly endedSaid: string;
    readonly invalid: string;
    readonly failed: string;
    readonly refused: { readonly [R in StaffRefusal]: string };
  };
}

const en: StaffStrings = {
  page: {
    title: 'Staff',
    lead: 'Who signs in to the command center, their role, and the outlets or warehouses each one holds.',
    loadFailed: 'Could not load the staff accounts.',
    none: 'No staff accounts yet.',
    columns: { account: 'Account', role: 'Role', holds: 'Holds', status: 'Status' },
    emailsFailed: "Couldn't read the accounts' emails, so each shows the end of its number. Open the page again to try again.",
    you: 'You',
    yours: (email) => `${email} (you)`,
    account: (end) => `Account …${end}`,
    active: 'Active',
    ended: 'Ended',
    everyOutlet: 'Every outlet',
    roles: { owner: 'Owner', 'operations-manager': 'Operations manager', 'outlet-manager': 'Outlet manager', 'warehouse-manager': 'Warehouse manager', cashier: 'Cashier (older account)' },
    holdsOf: { 'outlet-manager': 'Outlets', 'warehouse-manager': 'Warehouses' },
    nothingToPick: { 'outlet-manager': 'There are no outlets to pick yet. Add an outlet first.', 'warehouse-manager': 'There are no warehouses to pick yet. Add one on Stock locations first.' },
    pickOne: 'Pick at least one.',
    couldNotRead: (label) => `Could not read ${label}. Open the page again to try.`,
    add: 'Add account',
    addLead: 'They sign in with this email and password. Give them the password yourself.',
    email: 'Email',
    password: 'Password',
    passwordHint: 'At least 12 characters.',
    role: 'Role',
    added: 'Account added. They can sign in now.',
    change: 'Change role',
    changeLead: 'A change holds from their next request. They stay signed in.',
    saved: 'Saved. It holds from their next request.',
    save: 'Save',
    saving: 'Saving…',
    end: 'End account',
    endAsk: 'End this account? It can no longer sign in, and its sessions end now. What it did stays on record.',
    keep: 'Keep it',
    ending: 'Ending…',
    endedSaid: 'Account ended.',
    invalid: 'Check the email address, and a password of at least 12 characters.',
    failed: 'Could not save. Try again.',
    refused: {
      'owner only': 'Only an owner can do that.',
      'unknown account': 'That account is not in this group.',
      'account ended': 'That account has ended.',
      'last owner': 'The group needs at least one owner, so its last owner stays an owner.',
      'no outlets': 'Pick at least one outlet.',
      'unknown outlet': 'One of those outlets is not in this group.',
      'no stock locations': 'Pick at least one warehouse.',
      'not an outlet manager': 'Only an outlet manager is given outlets.',
      'not a warehouse manager': 'Only a warehouse manager is given warehouses.',
      'email taken': 'That email already has an account.',
    },
  },
};

const ms: StaffStrings = {
  page: {
    title: 'Kakitangan',
    lead: 'Siapa yang log masuk ke pusat arahan, peranan mereka, dan outlet atau gudang yang dipegang setiap seorang.',
    loadFailed: 'Tidak dapat memuatkan akaun kakitangan.',
    none: 'Belum ada akaun kakitangan.',
    columns: { account: 'Akaun', role: 'Peranan', holds: 'Pegangan', status: 'Status' },
    emailsFailed: 'Tidak dapat membaca e-mel akaun, jadi setiap akaun menunjukkan hujung nombornya. Buka halaman sekali lagi untuk cuba semula.',
    you: 'Anda',
    yours: (email) => `${email} (anda)`,
    account: (end) => `Akaun …${end}`,
    active: 'Aktif',
    ended: 'Ditamatkan',
    everyOutlet: 'Semua outlet',
    roles: { owner: 'Pemilik', 'operations-manager': 'Pengurus operasi', 'outlet-manager': 'Pengurus outlet', 'warehouse-manager': 'Pengurus gudang', cashier: 'Juruwang (akaun lama)' },
    holdsOf: { 'outlet-manager': 'Outlet', 'warehouse-manager': 'Gudang' },
    nothingToPick: { 'outlet-manager': 'Belum ada outlet untuk dipilih. Tambah outlet dahulu.', 'warehouse-manager': 'Belum ada gudang untuk dipilih. Tambah gudang di Lokasi stok dahulu.' },
    pickOne: 'Pilih sekurang-kurangnya satu.',
    couldNotRead: (label) => `Tidak dapat membaca ${label}. Buka halaman sekali lagi untuk mencuba.`,
    add: 'Tambah akaun',
    addLead: 'Mereka log masuk dengan e-mel dan kata laluan ini. Berikan kata laluan itu sendiri.',
    email: 'E-mel',
    password: 'Kata laluan',
    passwordHint: 'Sekurang-kurangnya 12 aksara.',
    role: 'Peranan',
    added: 'Akaun ditambah. Mereka boleh log masuk sekarang.',
    change: 'Tukar peranan',
    changeLead: 'Perubahan berkuat kuasa pada permintaan mereka yang seterusnya. Mereka kekal log masuk.',
    saved: 'Disimpan. Ia berkuat kuasa pada permintaan mereka yang seterusnya.',
    save: 'Simpan',
    saving: 'Menyimpan…',
    end: 'Tamatkan akaun',
    endAsk: 'Tamatkan akaun ini? Ia tidak boleh log masuk lagi, dan sesinya tamat sekarang. Apa yang telah dibuatnya kekal dalam rekod.',
    keep: 'Kekalkan',
    ending: 'Menamatkan…',
    endedSaid: 'Akaun ditamatkan.',
    invalid: 'Semak alamat e-mel, dan kata laluan sekurang-kurangnya 12 aksara.',
    failed: 'Tidak dapat menyimpan. Cuba lagi.',
    refused: {
      'owner only': 'Hanya pemilik boleh berbuat demikian.',
      'unknown account': 'Akaun itu bukan dalam kumpulan ini.',
      'account ended': 'Akaun itu telah ditamatkan.',
      'last owner': 'Kumpulan perlukan sekurang-kurangnya seorang pemilik, jadi pemilik terakhirnya kekal pemilik.',
      'no outlets': 'Pilih sekurang-kurangnya satu outlet.',
      'unknown outlet': 'Salah satu outlet itu bukan dalam kumpulan ini.',
      'no stock locations': 'Pilih sekurang-kurangnya satu gudang.',
      'not an outlet manager': 'Hanya pengurus outlet diberi outlet.',
      'not a warehouse manager': 'Hanya pengurus gudang diberi gudang.',
      'email taken': 'E-mel itu sudah mempunyai akaun.',
    },
  },
};

const zh: StaffStrings = {
  page: {
    title: '员工',
    lead: '谁登录指挥中心、各自的角色，以及每人负责的门店或仓库。',
    loadFailed: '无法载入员工账户。',
    none: '还没有员工账户。',
    columns: { account: '账户', role: '角色', holds: '负责', status: '状态' },
    emailsFailed: '无法读取账户的电子邮件，因此每个账户显示其编号末尾。请重新打开页面再试。',
    you: '您',
    yours: (email) => `${email}（您）`,
    account: (end) => `账户 …${end}`,
    active: '使用中',
    ended: '已停用',
    everyOutlet: '所有门店',
    roles: { owner: '店主', 'operations-manager': '运营经理', 'outlet-manager': '门店经理', 'warehouse-manager': '仓库经理', cashier: '收银员（旧账户）' },
    holdsOf: { 'outlet-manager': '门店', 'warehouse-manager': '仓库' },
    nothingToPick: { 'outlet-manager': '还没有可选的门店。请先添加门店。', 'warehouse-manager': '还没有可选的仓库。请先在库存地点添加仓库。' },
    pickOne: '请至少选一个。',
    couldNotRead: (label) => `无法读取${label}。请重新打开页面再试。`,
    add: '添加账户',
    addLead: '他们用这个电邮和密码登录。请亲自把密码交给他们。',
    email: '电邮',
    password: '密码',
    passwordHint: '至少 12 个字符。',
    role: '角色',
    added: '账户已添加，他们现在可以登录。',
    change: '更改角色',
    changeLead: '更改从他们的下一个请求起生效，他们不会被登出。',
    saved: '已保存，从他们的下一个请求起生效。',
    save: '保存',
    saving: '正在保存…',
    end: '停用账户',
    endAsk: '停用这个账户？它将无法再登录，现有登录立即结束。它做过的记录会保留。',
    keep: '保留',
    ending: '正在停用…',
    endedSaid: '账户已停用。',
    invalid: '请检查电邮地址，密码至少 12 个字符。',
    failed: '无法保存，请再试一次。',
    refused: {
      'owner only': '只有店主可以这样做。',
      'unknown account': '这个账户不在本集团。',
      'account ended': '这个账户已停用。',
      'last owner': '集团至少需要一位店主，所以最后一位店主不能更改。',
      'no outlets': '请至少选一个门店。',
      'unknown outlet': '其中一个门店不在本集团。',
      'no stock locations': '请至少选一个仓库。',
      'not an outlet manager': '只有门店经理才会被分配门店。',
      'not a warehouse manager': '只有仓库经理才会被分配仓库。',
      'email taken': '这个电邮已经有账户。',
    },
  },
};

export const t: StaffStrings = byLocale({ en, zh, ms });

export const isStaffRefusal = (refusal: string): refusal is StaffRefusal => refusal in en.page.refused;
