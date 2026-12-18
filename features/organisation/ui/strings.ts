import { byLocale } from '@makan/command-center/kit';
import type { MediaSize } from '@makan/contracts/client';

/** Every word the organisation's pages show, one object per locale of the same type. */
export interface OrganisationStrings {
  /** The Staff page's outlet picker, which organisation fills: an outlet manager's outlets. */
  readonly staffOutlets: string;
  readonly home: {
    readonly needsAttention: string;
    readonly nothing: string;
    readonly lead: string;
  };
  readonly pictures: {
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly usedOn: string;
    readonly needs: string;
    readonly formats: string;
    readonly largest: string;
    readonly picture: string;
    readonly pick: string;
    readonly change: string;
    readonly remove: string;
    readonly uploading: string;
    /** The shape and least width a slot needs, as the cloud checks it (kit/media.ts sizeNeeded, in this language). */
    readonly size: (size: MediaSize) => string;
    readonly kilobytes: (kb: number) => string;
    readonly wrongSize: (needs: string) => string;
    readonly wrongType: (formats: string) => string;
    readonly tooBig: (largest: string) => string;
    readonly failed: string;
  };
  readonly legalEntities: {
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly add: string;
    readonly addTitle: string;
    readonly addLead: string;
    readonly change: string;
    readonly changeTitle: (name: string) => string;
    readonly changeLead: string;
    /** Under the form: the business day a save applies from, by the decider's rule. */
    readonly savedFrom: (day: string) => string;
    /** A save stopped: the legal entity was changed since the form opened (another tab, another owner). */
    readonly changedSince: string;
    /** For a staff member whose role does not see legal entities (an outlet manager). */
    readonly notYours: string;
    /** Who last set a row: the reader, another staff account, or the system. */
    readonly who: { readonly you: string; readonly another: string; readonly system: string };
    /** Heads a version that waits: the business days it applies to; those before keep the values above. */
    readonly pending: (day: string) => string;
    readonly save: string;
    readonly saving: string;
    readonly cancel: string;
    readonly optional: string;
    readonly failed: string;
    readonly fields: { readonly [F in 'registeredName' | 'ssmNumber' | 'oldSsmNumber' | 'tin' | 'msicCode' | 'businessActivity' | 'contactNumber' | 'lines' | 'postcode' | 'city' | 'state' | 'sstNumber' | 'sstFrom' | 'sstUntil']: { readonly label: string; readonly hint: string } };
    readonly lines: { readonly line: (n: number) => string; readonly remove: (n: number) => string; readonly add: string };
    readonly pickState: string;
    readonly sstRegistered: string;
    readonly sstHint: string;
    readonly problems: { readonly [P in 'required' | 'ssmNumber' | 'oldSsmNumber' | 'tin' | 'tinIndividual' | 'msicCode' | 'contactNumber' | 'postcode' | 'state' | 'sstNumber' | 'sstFrom' | 'sstUntil']: string } & { readonly tinEndsInZero: (tin: string) => string; readonly tinZeroAfterPrefix: (tin: string) => string };
    /** The contact number, masked on the page until the owner asks to see it whole. */
    readonly phone: { readonly show: string; readonly hide: string; readonly failed: string };
    readonly facts: {
      readonly sst: string;
      readonly sstNone: string;
      readonly sstSince: (number: string, from: string) => string;
      readonly sstEnded: (number: string, from: string, until: string) => string;
      readonly address: string;
      readonly appliesFrom: string;
      readonly lastSet: string;
      readonly setBy: (when: string, who: string) => string;
      readonly outlets: string;
      readonly noOutlets: string;
    };
    readonly outlets: {
      readonly title: string;
      readonly lead: string;
      readonly none: string;
      readonly pick: string;
      readonly set: string;
      readonly notSet: string;
      readonly since: (name: string, day: string) => string;
      readonly from: (name: string, day: string) => string;
      readonly moving: (name: string, day: string, was: string) => string;
      readonly abroad: string;
      readonly wouldApply: (day: string) => string;
      readonly already: (name: string) => string;
      readonly alreadyMoving: (name: string, day: string) => string;
      readonly changedSince: string;
    };
    /** A refusal of `set legal entity` or `set outlet legal entity`, in the owner's words. */
    readonly refused: Readonly<Record<string, string>>;
  };
  readonly stations: {
    readonly title: string;
    readonly lead: string;
    readonly loading: string;
    readonly loadFailed: string;
    readonly none: string;
    readonly notYours: string;
    readonly name: string;
    readonly kind: string;
    readonly letters: string;
    readonly state: string;
    readonly roles: Readonly<Record<'cashier' | 'voucher' | 'unattended' | 'kds' | 'stock', string>>;
    readonly states: { readonly unscanned: string; readonly waiting: string; readonly authorised: string; readonly cutOff: string };
    readonly manage: string;
    readonly at: (place: string) => string;
    readonly stockAt: (place: string) => string;
    readonly add: {
      readonly title: string;
      readonly lead: string;
      readonly place: string;
      readonly pickPlace: string;
      readonly name: string;
      readonly kind: string;
      readonly letters: string;
      readonly lettersHint: string;
      readonly save: string;
      readonly saving: string;
      readonly added: (name: string) => string;
    };
    readonly scan: {
      readonly title: (name: string) => string;
      readonly lead: string;
      readonly open: string;
      readonly close: string;
      readonly noCamera: string;
      readonly pasteLabel: string;
      readonly pasteHint: string;
      readonly use: string;
      readonly binding: string;
      readonly notPairing: string;
      readonly bound: (name: string) => string;
    };
    readonly rename: { readonly title: string; readonly label: string; readonly save: string; readonly saving: string; readonly done: (name: string) => string };
    readonly cutOff: {
      readonly title: string;
      readonly lead: string;
      readonly reason: string;
      readonly reasonHint: string;
      readonly save: string;
      readonly saving: string;
      readonly done: (name: string) => string;
      readonly nothing: string;
    };
    readonly nameNeeded: string;
    readonly lettersNeeded: string;
    readonly failed: string;
    /** A refusal of a station command, in the manager's words. */
    readonly refused: Readonly<Record<string, string>>;
  };
}

const shape = (size: MediaSize, square: string, wide: string, tall: string) => (size.aspect.width === size.aspect.height ? square : `${String(size.aspect.width)}:${String(size.aspect.height)} ${size.aspect.width > size.aspect.height ? wide : tall}`);

const en: OrganisationStrings = {
  staffOutlets: 'Outlets',
  home: {
    needsAttention: 'Needs attention',
    nothing: 'Nothing needs you right now.',
    lead: 'Each line comes from the page that knows it. Open it there to settle it, and the line goes by itself.',
  },
  pictures: {
    title: 'Pictures',
    lead: 'Each picture here shows everywhere it is used. Upload it once and every page that uses it shows the new one.',
    loading: 'Loading the pictures',
    loadFailed: 'Could not load the pictures.',
    none: 'There are no pictures to set yet.',
    usedOn: 'Used on',
    needs: 'Size',
    formats: 'Formats',
    largest: 'Largest file',
    picture: 'Picture',
    pick: 'Upload picture',
    change: 'Change picture',
    remove: 'Remove',
    uploading: 'Uploading',
    size: (size) => `${shape(size, 'Square', 'wide', 'tall')}, at least ${String(size.minWidth)} px wide`,
    kilobytes: (kb) => `${String(kb)} KB`,
    wrongSize: (needs) => `This picture is the wrong size. Size needed: ${needs}.`,
    wrongType: (formats) => `This picture is not ${formats}.`,
    tooBig: (largest) => `This picture is too big. The largest file is ${largest}.`,
    failed: 'Could not save the picture. Please try again.',
  },
  legalEntities: {
    title: 'Legal entities',
    lead: 'Each company of the group, as LHDN and SSM know it, and which one each outlet trades under. E-invoices and the books read them from here.',
    loading: 'Loading the legal entities',
    loadFailed: 'Could not load the legal entities.',
    none: 'No legal entity yet. Add the company each outlet trades under.',
    add: 'Add a legal entity',
    addTitle: 'New legal entity',
    addLead: 'As on its SSM registration and LHDN records.',
    change: 'Change',
    changeTitle: (name) => `Change ${name}`,
    changeLead: 'A business day already open at an outlet trading under it keeps the values in force; a change applies once that day has closed.',
    savedFrom: (day) => `Saved now, this applies to business days from ${day}.`,
    changedSince: 'This legal entity was changed since you opened this form, in another tab or by another owner. Nothing was saved. Cancel and open it again to see the change.',
    notYours: "Legal entities are for the group's owner to see and set. Ask an owner if something here needs changing.",
    who: { you: 'you', another: 'another staff account', system: 'the system' },
    pending: (day) => `For business days from ${day}; days before it keep the values above:`,
    save: 'Save',
    saving: 'Saving',
    cancel: 'Cancel',
    optional: 'optional',
    failed: 'Could not save. Please try again.',
    fields: {
      registeredName: { label: 'Registered name', hint: 'As registered with SSM, such as Contoh Makan Sdn. Bhd.' },
      ssmNumber: { label: 'SSM number', hint: 'The 12-digit registration number, such as 202201033061' },
      oldSsmNumber: { label: 'Old SSM number', hint: 'Registered before 2019: the older form, such as 1478758-K' },
      tin: { label: 'TIN', hint: 'As on your LHDN letter, such as C1234567890. Leave out a 0 right after the letters; add a 0 at the end if yours has none' },
      msicCode: { label: 'MSIC code', hint: '5 digits: 56101 for a restaurant' },
      businessActivity: { label: 'Business activity', hint: 'In a few words, such as Restaurant' },
      contactNumber: { label: 'Contact number', hint: 'The business number printed on every e-invoice, such as 03-2141 1234' },
      lines: { label: 'Address', hint: 'Up to three lines, without the postcode and city' },
      postcode: { label: 'Postcode', hint: '' },
      city: { label: 'City', hint: '' },
      state: { label: 'State', hint: '' },
      sstNumber: { label: 'SST registration number', hint: 'Such as W10-1808-32000001' },
      sstFrom: { label: 'Registered from', hint: 'The date on the SST certificate' },
      sstUntil: { label: 'Registration ended', hint: 'The last day it applied, once cancelled' },
    },
    lines: { line: (n) => `Address line ${String(n)}`, remove: (n) => `Remove address line ${String(n)}`, add: 'Add a line' },
    pickState: 'Choose a state',
    sstRegistered: 'Registered for SST',
    sstHint: 'Its SST registration number and the dates it applies, as on the certificate',
    problems: {
      required: 'Fill this in.',
      ssmNumber: 'Enter the 12 digits of the SSM number, such as 202201033061.',
      oldSsmNumber: 'Enter the older form as SSM prints it: the number, a dash and a letter, such as 1478758-K.',
      tin: "Enter the company's TIN as LHDN gives it, such as C1234567890.",
      tinIndividual: "This is a person's TIN. A sole proprietor's own TIN (IG) is not supported yet: enter the company's.",
      tinEndsInZero: (tin) => `MyInvois takes this TIN with a 0 added at the end: ${tin}.`,
      tinZeroAfterPrefix: (tin) => `MyInvois takes this TIN without the 0 after the letters: ${tin}.`,
      msicCode: 'Enter the 5-digit MSIC code.',
      contactNumber: 'Enter a phone number, such as 03-2141 1234.',
      postcode: 'Enter the 5-digit postcode.',
      state: 'Choose the state.',
      sstNumber: 'Enter the SST registration number as on the certificate.',
      sstFrom: 'Enter the date it was registered from.',
      sstUntil: 'The end date is before the date it was registered from.',
    },
    phone: { show: 'Show the contact number', hide: 'Hide the contact number', failed: 'Could not show the number. Please try again.' },
    facts: {
      sst: 'SST',
      sstNone: 'Not registered',
      sstSince: (number, from) => `${number}, from ${from}`,
      sstEnded: (number, from, until) => `${number}, ${from} to ${until}`,
      address: 'Address',
      appliesFrom: 'Applies from',
      lastSet: 'Last set',
      setBy: (when, who) => `${when}, by ${who}`,
      outlets: 'Outlets',
      noOutlets: 'None yet',
    },
    outlets: {
      title: 'Outlets',
      lead: "The legal entity each outlet trades under: its sales are that company's. Pick one to see the business day it applies from.",
      none: 'No outlet yet.',
      pick: 'Choose a legal entity',
      set: 'Set',
      notSet: 'Not set yet',
      since: (name, day) => `${name}, from ${day}`,
      from: (name, day) => `${name}, from ${day}`,
      moving: (name, day, was) => `${name} from ${day}; ${was} until then`,
      abroad: 'Trades in another country: a legal entity there is not supported yet.',
      wouldApply: (day) => `Set now, this applies to business days from ${day}.`,
      already: (name) => `Already trades under ${name}.`,
      alreadyMoving: (name, day) => `Already set to ${name} from ${day}.`,
      changedSince: "This outlet's legal entity was changed since the page loaded, in another tab or by another owner. Nothing was set. Reload the page to see it.",
    },
    refused: {
      'legal entity already recorded': 'A legal entity with this SSM number, in either form, is already recorded.',
      'tin not valid': "This is not a company's TIN. It looks like C1234567890; a sole proprietor's own TIN (IG) is not supported yet.",
      'legal entity in another market': 'This outlet trades in another country than this legal entity.',
      'unknown legal entity': 'This legal entity is not recorded. Reload the page.',
      'unknown outlet': 'This outlet is not recorded. Reload the page.',
    },
  },
  stations: {
    title: 'Stations',
    lead: 'Every device that sells, cooks or records stock: add a station, then scan the pairing QR on the device to authorise it. Cut a lost or stolen device off at once.',
    loading: 'Loading the stations',
    loadFailed: 'Could not load the stations.',
    none: 'No station yet. Add one, then scan the device it runs on.',
    notYours: 'Only an owner or a manager sets up stations.',
    name: 'Name',
    kind: 'Kind',
    letters: 'Receipt letters',
    state: 'State',
    roles: { cashier: 'Cashier', voucher: 'Voucher machine', unattended: 'Kiosk', kds: 'Kitchen screen', stock: 'Stock phone' },
    states: { unscanned: 'Not authorised', waiting: 'Scanned, waiting for the device', authorised: 'Authorised', cutOff: 'Cut off' },
    manage: 'Manage',
    at: (place) => `At ${place}`,
    stockAt: (place) => `Stock at ${place}`,
    add: {
      title: 'Add a station',
      lead: 'A stock phone belongs to one stock location. Every other station belongs to an outlet.',
      place: 'Where it is',
      pickPlace: 'Pick an outlet or a stock location',
      name: 'Name',
      kind: 'Kind',
      letters: 'Receipt letters',
      lettersHint: '1 to 3 capital letters, unique at this place, printed on its receipts and records.',
      save: 'Add station',
      saving: 'Adding',
      added: (name) => `${name} is added. Scan its device to authorise it.`,
    },
    scan: {
      title: (name) => `Authorise ${name}`,
      lead: 'Open the station app on the device and point this camera at the pairing QR it shows. Scanning again resets the device.',
      open: 'Scan pairing QR',
      close: 'Stop scanning',
      noCamera: 'This browser has no camera, or it was refused. Paste the pairing text from the device instead.',
      pasteLabel: 'Pairing text',
      pasteHint: 'Starts with MKP1:',
      use: 'Authorise',
      binding: 'Authorising',
      notPairing: 'That is not a pairing QR. Scan the QR the station app shows.',
      bound: (name) => `${name} is authorised. The device signs in within a few seconds.`,
    },
    rename: { title: 'Rename', label: 'New name', save: 'Rename', saving: 'Renaming', done: (name) => `Renamed to ${name}.` },
    cutOff: {
      title: 'Cut the device off',
      lead: 'For a lost or stolen device. It stops selling and recording at once, and sales it still holds never reach the cloud. Scan a device again to use the station.',
      reason: 'Reason',
      reasonHint: '10 to 500 characters.',
      save: 'Cut off',
      saving: 'Cutting off',
      done: (name) => `${name} is cut off.`,
      nothing: 'No device holds this station, so there was nothing to cut off.',
    },
    nameNeeded: 'Give the station a name.',
    lettersNeeded: 'Give 1 to 3 capital letters.',
    failed: 'Could not save. Please try again.',
    refused: {
      'unknown outlet': 'That outlet is not in the group.',
      'outside your outlets': 'That station is at an outlet you do not manage.',
      'station not set': 'Add the station first, then scan its device.',
      'station in another outlet': 'That station belongs to another outlet.',
      'station in another stock location': 'That station belongs to another stock location.',
      'pairing QR already used': 'That pairing QR was already used. Ask the device to show a new one.',
      'station code taken': 'Another station here already has those receipt letters.',
      'pairing scan needed': 'Scan the device to authorise it.',
      'unknown station': 'That station is not in the group.',
      'reason missing': 'Give a reason of 10 to 500 characters.',
    },
  },
};

const ms: OrganisationStrings = {
  staffOutlets: 'Outlet',
  home: {
    needsAttention: 'Perlu perhatian',
    nothing: 'Tiada apa-apa yang perlu anda uruskan sekarang.',
    lead: 'Setiap baris datang dari halaman yang mengetahuinya. Bukanya di sana untuk menyelesaikannya, dan baris itu hilang dengan sendirinya.',
  },
  pictures: {
    title: 'Gambar',
    lead: 'Setiap gambar di sini dipaparkan di semua tempat ia digunakan. Muat naik sekali dan setiap halaman yang menggunakannya akan memaparkan gambar baharu.',
    loading: 'Memuatkan gambar',
    loadFailed: 'Gambar tidak dapat dimuatkan.',
    none: 'Belum ada gambar untuk ditetapkan.',
    usedOn: 'Digunakan di',
    needs: 'Saiz',
    formats: 'Format',
    largest: 'Fail terbesar',
    picture: 'Gambar',
    pick: 'Muat naik gambar',
    change: 'Tukar gambar',
    remove: 'Buang',
    uploading: 'Memuat naik',
    size: (size) => `${shape(size, 'Segi empat sama', 'melebar', 'meninggi')}, sekurang-kurangnya ${String(size.minWidth)} px lebar`,
    kilobytes: (kb) => `${String(kb)} KB`,
    wrongSize: (needs) => `Saiz gambar ini salah. Saiz diperlukan: ${needs}.`,
    wrongType: (formats) => `Gambar ini bukan ${formats}.`,
    tooBig: (largest) => `Gambar ini terlalu besar. Fail terbesar ialah ${largest}.`,
    failed: 'Gambar tidak dapat disimpan. Sila cuba lagi.',
  },
  legalEntities: {
    title: 'Entiti sah',
    lead: 'Setiap syarikat dalam kumpulan, seperti yang dikenali LHDN dan SSM, dan syarikat bagi setiap cawangan. E-invois dan akaun membacanya dari sini.',
    loading: 'Memuatkan entiti sah',
    loadFailed: 'Entiti sah tidak dapat dimuatkan.',
    none: 'Belum ada entiti sah. Tambah syarikat bagi setiap cawangan.',
    add: 'Tambah entiti sah',
    addTitle: 'Entiti sah baharu',
    addLead: 'Seperti dalam pendaftaran SSM dan rekod LHDN.',
    change: 'Ubah',
    changeTitle: (name) => `Ubah ${name}`,
    changeLead: 'Hari perniagaan yang sedang dibuka di cawangan yang berniaga di bawahnya kekal dengan nilai semasa; perubahan berkuat kuasa selepas hari itu ditutup.',
    savedFrom: (day) => `Jika disimpan sekarang, ini berkuat kuasa untuk hari perniagaan mulai ${day}.`,
    changedSince: 'Entiti sah ini telah diubah sejak anda membuka borang ini, di tab lain atau oleh pemilik lain. Tiada apa-apa disimpan. Batal dan buka semula untuk melihat perubahan itu.',
    notYours: 'Entiti sah hanya untuk pemilik kumpulan lihat dan tetapkan. Minta pemilik jika ada yang perlu diubah.',
    who: { you: 'anda', another: 'akaun kakitangan lain', system: 'sistem' },
    pending: (day) => `Untuk hari perniagaan mulai ${day}; hari sebelumnya kekal dengan nilai di atas:`,
    save: 'Simpan',
    saving: 'Menyimpan',
    cancel: 'Batal',
    optional: 'pilihan',
    failed: 'Tidak dapat disimpan. Sila cuba lagi.',
    fields: {
      registeredName: { label: 'Nama berdaftar', hint: 'Seperti didaftarkan dengan SSM, contohnya Contoh Makan Sdn. Bhd.' },
      ssmNumber: { label: 'Nombor SSM', hint: 'Nombor pendaftaran 12 digit, contohnya 202201033061' },
      oldSsmNumber: { label: 'Nombor SSM lama', hint: 'Didaftarkan sebelum 2019: bentuk lama, contohnya 1478758-K' },
      tin: { label: 'TIN', hint: 'Seperti dalam surat LHDN, contohnya C1234567890. Tinggalkan 0 selepas huruf; tambah 0 di hujung jika tiada' },
      msicCode: { label: 'Kod MSIC', hint: '5 digit: 56101 untuk restoran' },
      businessActivity: { label: 'Aktiviti perniagaan', hint: 'Dalam beberapa perkataan, contohnya Restoran' },
      contactNumber: { label: 'Nombor telefon', hint: 'Nombor perniagaan yang dicetak pada setiap e-invois, contohnya 03-2141 1234' },
      lines: { label: 'Alamat', hint: 'Sehingga tiga baris, tanpa poskod dan bandar' },
      postcode: { label: 'Poskod', hint: '' },
      city: { label: 'Bandar', hint: '' },
      state: { label: 'Negeri', hint: '' },
      sstNumber: { label: 'Nombor pendaftaran SST', hint: 'Contohnya W10-1808-32000001' },
      sstFrom: { label: 'Berdaftar mulai', hint: 'Tarikh pada sijil SST' },
      sstUntil: { label: 'Pendaftaran tamat', hint: 'Hari terakhir ia terpakai, selepas dibatalkan' },
    },
    lines: { line: (n) => `Baris alamat ${String(n)}`, remove: (n) => `Buang baris alamat ${String(n)}`, add: 'Tambah baris' },
    pickState: 'Pilih negeri',
    sstRegistered: 'Berdaftar SST',
    sstHint: 'Nombor pendaftaran SST dan tarikh ia berkuat kuasa, seperti dalam sijil',
    problems: {
      required: 'Sila isi.',
      ssmNumber: 'Masukkan 12 digit nombor SSM, contohnya 202201033061.',
      oldSsmNumber: 'Masukkan bentuk lama seperti dicetak SSM: nombor, sengkang dan huruf, contohnya 1478758-K.',
      tin: 'Masukkan TIN syarikat seperti diberi LHDN, contohnya C1234567890.',
      tinIndividual: 'Ini TIN individu. TIN peribadi pemilik tunggal (IG) belum disokong: masukkan TIN syarikat.',
      tinEndsInZero: (tin) => `MyInvois menerima TIN ini dengan 0 ditambah di hujung: ${tin}.`,
      tinZeroAfterPrefix: (tin) => `MyInvois menerima TIN ini tanpa 0 selepas huruf: ${tin}.`,
      msicCode: 'Masukkan kod MSIC 5 digit.',
      contactNumber: 'Masukkan nombor telefon, contohnya 03-2141 1234.',
      postcode: 'Masukkan poskod 5 digit.',
      state: 'Pilih negeri.',
      sstNumber: 'Masukkan nombor pendaftaran SST seperti pada sijil.',
      sstFrom: 'Masukkan tarikh berdaftar.',
      sstUntil: 'Tarikh tamat lebih awal daripada tarikh berdaftar.',
    },
    phone: { show: 'Tunjuk nombor telefon', hide: 'Sembunyi nombor telefon', failed: 'Nombor tidak dapat ditunjukkan. Sila cuba lagi.' },
    facts: {
      sst: 'SST',
      sstNone: 'Tidak berdaftar',
      sstSince: (number, from) => `${number}, mulai ${from}`,
      sstEnded: (number, from, until) => `${number}, ${from} hingga ${until}`,
      address: 'Alamat',
      appliesFrom: 'Berkuat kuasa mulai',
      lastSet: 'Kali terakhir ditetapkan',
      setBy: (when, who) => `${when}, oleh ${who}`,
      outlets: 'Cawangan',
      noOutlets: 'Belum ada',
    },
    outlets: {
      title: 'Cawangan',
      lead: 'Entiti sah bagi setiap cawangan: jualannya milik syarikat itu. Pilih satu untuk melihat hari perniagaan ia mula berkuat kuasa.',
      none: 'Belum ada cawangan.',
      pick: 'Pilih entiti sah',
      set: 'Tetapkan',
      notSet: 'Belum ditetapkan',
      since: (name, day) => `${name}, mulai ${day}`,
      from: (name, day) => `${name}, mulai ${day}`,
      moving: (name, day, was) => `${name} mulai ${day}; ${was} sehingga itu`,
      abroad: 'Berniaga di negara lain: entiti sah di sana belum disokong.',
      wouldApply: (day) => `Jika ditetapkan sekarang, ini berkuat kuasa untuk hari perniagaan mulai ${day}.`,
      already: (name) => `Sudah berniaga di bawah ${name}.`,
      alreadyMoving: (name, day) => `Sudah ditetapkan kepada ${name} mulai ${day}.`,
      changedSince: 'Entiti sah cawangan ini telah diubah sejak halaman dimuatkan, di tab lain atau oleh pemilik lain. Tiada apa-apa ditetapkan. Muat semula halaman untuk melihatnya.',
    },
    refused: {
      'legal entity already recorded': 'Entiti sah dengan nombor SSM ini, dalam mana-mana bentuk, sudah direkodkan.',
      'tin not valid': 'Ini bukan TIN syarikat. Ia seperti C1234567890; TIN peribadi pemilik tunggal (IG) belum disokong.',
      'legal entity in another market': 'Cawangan ini berniaga di negara lain daripada entiti sah ini.',
      'unknown legal entity': 'Entiti sah ini tidak direkodkan. Muat semula halaman.',
      'unknown outlet': 'Cawangan ini tidak direkodkan. Muat semula halaman.',
    },
  },
  stations: {
    title: 'Stesen',
    lead: 'Setiap peranti yang menjual, memasak atau merekod stok: tambah stesen, kemudian imbas QR pasangan pada peranti untuk membenarkannya. Putuskan peranti yang hilang atau dicuri serta-merta.',
    loading: 'Memuatkan stesen',
    loadFailed: 'Tidak dapat memuatkan stesen.',
    none: 'Belum ada stesen. Tambah satu, kemudian imbas perantinya.',
    notYours: 'Hanya pemilik atau pengurus menyediakan stesen.',
    name: 'Nama',
    kind: 'Jenis',
    letters: 'Huruf resit',
    state: 'Keadaan',
    roles: { cashier: 'Juruwang', voucher: 'Mesin baucar', unattended: 'Kiosk', kds: 'Skrin dapur', stock: 'Telefon stok' },
    states: { unscanned: 'Belum dibenarkan', waiting: 'Diimbas, menunggu peranti', authorised: 'Dibenarkan', cutOff: 'Diputuskan' },
    manage: 'Urus',
    at: (place) => `Di ${place}`,
    stockAt: (place) => `Stok di ${place}`,
    add: {
      title: 'Tambah stesen',
      lead: 'Telefon stok milik satu lokasi stok. Stesen lain milik satu cawangan.',
      place: 'Lokasinya',
      pickPlace: 'Pilih cawangan atau lokasi stok',
      name: 'Nama',
      kind: 'Jenis',
      letters: 'Huruf resit',
      lettersHint: '1 hingga 3 huruf besar, unik di lokasi ini, dicetak pada resit dan rekodnya.',
      save: 'Tambah stesen',
      saving: 'Menambah',
      added: (name) => `${name} ditambah. Imbas perantinya untuk membenarkannya.`,
    },
    scan: {
      title: (name) => `Benarkan ${name}`,
      lead: 'Buka aplikasi stesen pada peranti dan halakan kamera ini ke QR pasangan yang dipaparkan. Imbasan semula menetapkan semula peranti.',
      open: 'Imbas QR pasangan',
      close: 'Berhenti mengimbas',
      noCamera: 'Pelayar ini tiada kamera, atau ia ditolak. Tampal teks pasangan dari peranti.',
      pasteLabel: 'Teks pasangan',
      pasteHint: 'Bermula dengan MKP1:',
      use: 'Benarkan',
      binding: 'Membenarkan',
      notPairing: 'Itu bukan QR pasangan. Imbas QR yang dipaparkan aplikasi stesen.',
      bound: (name) => `${name} dibenarkan. Peranti log masuk dalam beberapa saat.`,
    },
    rename: { title: 'Tukar nama', label: 'Nama baharu', save: 'Tukar nama', saving: 'Menukar', done: (name) => `Nama ditukar kepada ${name}.` },
    cutOff: {
      title: 'Putuskan peranti',
      lead: 'Untuk peranti yang hilang atau dicuri. Ia berhenti menjual dan merekod serta-merta, dan jualan yang masih dipegangnya tidak sampai ke awan. Imbas peranti semula untuk menggunakan stesen.',
      reason: 'Sebab',
      reasonHint: '10 hingga 500 aksara.',
      save: 'Putuskan',
      saving: 'Memutuskan',
      done: (name) => `${name} diputuskan.`,
      nothing: 'Tiada peranti memegang stesen ini, jadi tiada apa untuk diputuskan.',
    },
    nameNeeded: 'Beri stesen satu nama.',
    lettersNeeded: 'Beri 1 hingga 3 huruf besar.',
    failed: 'Tidak dapat menyimpan. Sila cuba lagi.',
    refused: {
      'unknown outlet': 'Cawangan itu tiada dalam kumpulan.',
      'outside your outlets': 'Stesen itu di cawangan yang bukan di bawah anda.',
      'station not set': 'Tambah stesen dahulu, kemudian imbas perantinya.',
      'station in another outlet': 'Stesen itu milik cawangan lain.',
      'station in another stock location': 'Stesen itu milik lokasi stok lain.',
      'pairing QR already used': 'QR pasangan itu sudah digunakan. Minta peranti memaparkan yang baharu.',
      'station code taken': 'Stesen lain di sini sudah menggunakan huruf resit itu.',
      'pairing scan needed': 'Imbas peranti untuk membenarkannya.',
      'unknown station': 'Stesen itu tiada dalam kumpulan.',
      'reason missing': 'Beri sebab 10 hingga 500 aksara.',
    },
  },
};

const zh: OrganisationStrings = {
  staffOutlets: '门店',
  home: {
    needsAttention: '待处理',
    nothing: '目前没有需要您处理的事项。',
    lead: '每一行都来自掌握该事项的页面。到那里打开并处理，这一行就会自动消失。',
  },
  pictures: {
    title: '图片',
    lead: '这里的每张图片会显示在所有用到它的地方。上传一次，所有用到它的页面都会显示新图片。',
    loading: '正在加载图片',
    loadFailed: '无法加载图片。',
    none: '还没有可以设置的图片。',
    usedOn: '用于',
    needs: '尺寸',
    formats: '格式',
    largest: '最大文件',
    picture: '图片',
    pick: '上传图片',
    change: '更换图片',
    remove: '移除',
    uploading: '正在上传',
    size: (size) => `${size.aspect.width === size.aspect.height ? '正方形' : `${String(size.aspect.width)}:${String(size.aspect.height)} ${size.aspect.width > size.aspect.height ? '横图' : '竖图'}`}，宽度至少 ${String(size.minWidth)} 像素`,
    kilobytes: (kb) => `${String(kb)} KB`,
    wrongSize: (needs) => `这张图片尺寸不对。需要：${needs}。`,
    wrongType: (formats) => `这张图片不是 ${formats}。`,
    tooBig: (largest) => `这张图片太大。最大文件为 ${largest}。`,
    failed: '无法保存图片，请重试。',
  },
  legalEntities: {
    title: '法律实体',
    lead: '集团的每家公司（按 LHDN 和 SSM 的记录），以及每家分店所属的公司。电子发票和账目从这里读取。',
    loading: '正在加载法律实体',
    loadFailed: '无法加载法律实体。',
    none: '还没有法律实体。请添加每家分店所属的公司。',
    add: '添加法律实体',
    addTitle: '新法律实体',
    addLead: '按 SSM 注册和 LHDN 记录填写。',
    change: '修改',
    changeTitle: (name) => `修改 ${name}`,
    changeLead: '以它的名义营业的分店，已开始的营业日仍按现行资料；修改在该营业日结束后生效。',
    savedFrom: (day) => `现在保存，将适用于 ${day} 起的营业日。`,
    changedSince: '自你打开此表单后，这个法律实体已在其他标签页或由其他东主修改。没有保存任何内容。请取消后重新打开以查看修改。',
    notYours: '法律实体只供集团东主查看和设定。如需修改，请联系东主。',
    who: { you: '你', another: '其他员工账号', system: '系统' },
    pending: (day) => `适用于 ${day} 起的营业日；之前的营业日仍按上面的资料：`,
    save: '保存',
    saving: '正在保存',
    cancel: '取消',
    optional: '选填',
    failed: '无法保存，请重试。',
    fields: {
      registeredName: { label: '注册名称', hint: '与 SSM 注册一致，例如 Contoh Makan Sdn. Bhd.' },
      ssmNumber: { label: 'SSM 号码', hint: '12 位注册号码，例如 202201033061' },
      oldSsmNumber: { label: '旧 SSM 号码', hint: '2019 年前注册：旧格式，例如 1478758-K' },
      tin: { label: 'TIN', hint: '按 LHDN 信函填写，例如 C1234567890。字母后的 0 不要填；如末尾没有 0，请补一个' },
      msicCode: { label: 'MSIC 代码', hint: '5 位数字：餐厅为 56101' },
      businessActivity: { label: '业务活动', hint: '简短描述，例如 Restaurant' },
      contactNumber: { label: '联系电话', hint: '印在每张电子发票上的公司电话，例如 03-2141 1234' },
      lines: { label: '地址', hint: '最多三行，不含邮编和城市' },
      postcode: { label: '邮编', hint: '' },
      city: { label: '城市', hint: '' },
      state: { label: '州属', hint: '' },
      sstNumber: { label: 'SST 注册号码', hint: '例如 W10-1808-32000001' },
      sstFrom: { label: '注册日期', hint: 'SST 证书上的日期' },
      sstUntil: { label: '注册结束', hint: '取消后最后适用的一天' },
    },
    lines: { line: (n) => `地址第 ${String(n)} 行`, remove: (n) => `删除地址第 ${String(n)} 行`, add: '添加一行' },
    pickState: '选择州属',
    sstRegistered: '已注册 SST',
    sstHint: 'SST 注册号码和适用日期，与证书一致',
    problems: {
      required: '请填写。',
      ssmNumber: '请填写 12 位 SSM 号码，例如 202201033061。',
      oldSsmNumber: '请按 SSM 的格式填写旧号码：数字、横线和字母，例如 1478758-K。',
      tin: '请按 LHDN 提供的格式填写公司 TIN，例如 C1234567890。',
      tinIndividual: '这是个人 TIN。暂不支持独资经营者的个人 TIN（IG）：请填写公司的 TIN。',
      tinEndsInZero: (tin) => `MyInvois 要求此 TIN 末尾补 0：${tin}。`,
      tinZeroAfterPrefix: (tin) => `MyInvois 要求此 TIN 去掉字母后的 0：${tin}。`,
      msicCode: '请填写 5 位 MSIC 代码。',
      contactNumber: '请填写电话号码，例如 03-2141 1234。',
      postcode: '请填写 5 位邮编。',
      state: '请选择州属。',
      sstNumber: '请按证书填写 SST 注册号码。',
      sstFrom: '请填写注册日期。',
      sstUntil: '结束日期早于注册日期。',
    },
    phone: { show: '显示联系电话', hide: '隐藏联系电话', failed: '无法显示号码，请重试。' },
    facts: {
      sst: 'SST',
      sstNone: '未注册',
      sstSince: (number, from) => `${number}，自 ${from} 起`,
      sstEnded: (number, from, until) => `${number}，${from} 至 ${until}`,
      address: '地址',
      appliesFrom: '生效日期',
      lastSet: '最后设定',
      setBy: (when, who) => `${when}，由${who}`,
      outlets: '分店',
      noOutlets: '暂无',
    },
    outlets: {
      title: '分店',
      lead: '每家分店所属的法律实体：分店的销售归该公司。选择一个即可看到它从哪个营业日起生效。',
      none: '还没有分店。',
      pick: '选择法律实体',
      set: '设定',
      notSet: '尚未设定',
      since: (name, day) => `${name}，自 ${day} 起`,
      from: (name, day) => `${name}，自 ${day} 起`,
      moving: (name, day, was) => `自 ${day} 起为 ${name}；在此之前为 ${was}`,
      abroad: '在其他国家营业：暂不支持当地的法律实体。',
      wouldApply: (day) => `现在设定，将适用于 ${day} 起的营业日。`,
      already: (name) => `已以 ${name} 的名义营业。`,
      alreadyMoving: (name, day) => `已设定为自 ${day} 起使用 ${name}。`,
      changedSince: '自页面加载后，这家分店的法律实体已在其他标签页或由其他东主修改。没有设定任何内容。请重新加载页面查看。',
    },
    refused: {
      'legal entity already recorded': '已有使用此 SSM 号码（任一格式）的法律实体。',
      'tin not valid': '这不是公司 TIN。格式如 C1234567890；独资经营者的个人 TIN（IG）暂不支持。',
      'legal entity in another market': '这家分店与该法律实体不在同一个国家营业。',
      'unknown legal entity': '没有这个法律实体的记录，请重新加载页面。',
      'unknown outlet': '没有这家分店的记录，请重新加载页面。',
    },
  },
  stations: {
    title: '站点',
    lead: '每台用于销售、出餐或记录库存的设备：先添加站点，再扫描设备上的配对二维码来授权。设备遗失或被盗时可立即切断。',
    loading: '正在加载站点',
    loadFailed: '无法加载站点。',
    none: '还没有站点。先添加一个，再扫描它运行的设备。',
    notYours: '只有业主或经理可以设置站点。',
    name: '名称',
    kind: '类型',
    letters: '收据字母',
    state: '状态',
    roles: { cashier: '收银台', voucher: '优惠券机', unattended: '自助点餐机', kds: '厨房屏幕', stock: '库存手机' },
    states: { unscanned: '未授权', waiting: '已扫描，等待设备', authorised: '已授权', cutOff: '已切断' },
    manage: '管理',
    at: (place) => `位于${place}`,
    stockAt: (place) => `库存位于${place}`,
    add: {
      title: '添加站点',
      lead: '库存手机属于一个库存地点，其他站点属于一家门店。',
      place: '所在地',
      pickPlace: '选择门店或库存地点',
      name: '名称',
      kind: '类型',
      letters: '收据字母',
      lettersHint: '1 至 3 个大写字母，在此地点唯一，印在其收据和记录上。',
      save: '添加站点',
      saving: '正在添加',
      added: (name) => `已添加${name}。扫描其设备来授权。`,
    },
    scan: {
      title: (name) => `授权${name}`,
      lead: '在设备上打开站点应用，用此摄像头对准它显示的配对二维码。再次扫描会重置设备。',
      open: '扫描配对二维码',
      close: '停止扫描',
      noCamera: '此浏览器没有摄像头，或已被拒绝。请改为粘贴设备上的配对文字。',
      pasteLabel: '配对文字',
      pasteHint: '以 MKP1: 开头',
      use: '授权',
      binding: '正在授权',
      notPairing: '这不是配对二维码。请扫描站点应用显示的二维码。',
      bound: (name) => `${name}已授权。设备将在几秒内登录。`,
    },
    rename: { title: '重命名', label: '新名称', save: '重命名', saving: '正在重命名', done: (name) => `已重命名为${name}。` },
    cutOff: {
      title: '切断设备',
      lead: '用于遗失或被盗的设备。它会立即停止销售和记录，它仍保存的销售将不会上传到云端。再次扫描设备即可使用此站点。',
      reason: '原因',
      reasonHint: '10 至 500 个字符。',
      save: '切断',
      saving: '正在切断',
      done: (name) => `${name}已切断。`,
      nothing: '没有设备持有此站点，因此无需切断。',
    },
    nameNeeded: '请为站点命名。',
    lettersNeeded: '请输入 1 至 3 个大写字母。',
    failed: '无法保存，请重试。',
    refused: {
      'unknown outlet': '该门店不在集团中。',
      'outside your outlets': '该站点位于您不管理的门店。',
      'station not set': '请先添加站点，再扫描其设备。',
      'station in another outlet': '该站点属于另一家门店。',
      'station in another stock location': '该站点属于另一个库存地点。',
      'pairing QR already used': '该配对二维码已被使用。请让设备显示新的二维码。',
      'station code taken': '此处另一站点已使用这些收据字母。',
      'pairing scan needed': '请扫描设备来授权。',
      'unknown station': '该站点不在集团中。',
      'reason missing': '请填写 10 至 500 个字符的原因。',
    },
  },
};

export const t: OrganisationStrings = byLocale({ en, zh, ms });
