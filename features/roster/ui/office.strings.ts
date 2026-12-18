import { byLocale } from '@makan/command-center/kit';

/** Every word the managers' roster pages show, one object per locale of the same type. */
export interface OfficeStrings {
  readonly common: {
    readonly outlet: string;
    readonly crewMember: string;
    readonly unnamed: string;
    readonly keep: string;
    readonly saving: string;
    readonly failed: string;
    readonly loadFailed: string;
    readonly noOutlets: string;
    readonly timeRange: (from: string, to: string) => string;
  };
  readonly plan: {
    readonly title: string;
    readonly lead: string;
    readonly weekOf: string;
    readonly day: string;
    readonly time: string;
    readonly role: string;
    readonly status: string;
    readonly draft: string;
    readonly published: string;
    readonly uncovered: string;
    readonly none: string;
    readonly noRole: string;
    readonly add: string;
    readonly adding: string;
    readonly date: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly timeInvalid: string;
    readonly noCrew: string;
    readonly added: string;
    readonly remove: string;
    readonly askRemove: (name: string, day: string) => string;
    readonly removed: string;
    readonly publish: string;
    readonly publishing: string;
    readonly publishLead: (drafts: number) => string;
    readonly publishedWeek: (count: number) => string;
    readonly nothingToPublish: string;
  };
  readonly attendance: {
    readonly title: string;
    readonly lead: string;
    readonly from: string;
    readonly to: string;
    readonly clockedIn: string;
    readonly clockedOut: string;
    readonly stillIn: string;
    readonly late: (minutes: number) => string;
    readonly onTime: string;
    readonly timing: string;
    readonly place: string;
    readonly places: Readonly<Record<'here' | 'away' | 'no reading' | 'no place set', string>>;
    readonly noShift: string;
    readonly corrected: (reason: string) => string;
    readonly none: string;
    readonly correct: string;
    readonly correctTitle: (name: string) => string;
    readonly newIn: string;
    readonly newOut: string;
    readonly reason: string;
    readonly reasonHint: string;
    readonly note: string;
    readonly noteHint: string;
    readonly unknownReason: string;
    readonly showNote: string;
    readonly noteFailed: string;
    readonly eraseNote: string;
    readonly askErase: (name: string) => string;
    readonly noteErased: string;
    readonly timeMissing: string;
    readonly outBeforeIn: string;
    readonly save: string;
    readonly cancel: string;
    readonly saved: string;
  };
  readonly requests: {
    readonly title: string;
    readonly lead: string;
    readonly leave: string;
    readonly noLeave: string;
    readonly kind: string;
    readonly days: string;
    readonly note: string;
    readonly showNote: string;
    readonly noteFailed: string;
    readonly eraseNote: string;
    readonly askErase: (name: string) => string;
    readonly noteErased: string;
    readonly grant: string;
    readonly askGrant: (name: string) => string;
    readonly granted: string;
    readonly decline: string;
    readonly askDecline: (name: string) => string;
    readonly declined: string;
    readonly swaps: string;
    readonly noSwaps: string;
    readonly shift: string;
    readonly from: string;
    readonly to: string;
    readonly approve: string;
    readonly askApprove: (from: string, to: string) => string;
    readonly approved: string;
    readonly refuse: string;
    readonly askRefuse: (from: string, to: string) => string;
    readonly refused: string;
    readonly decided: string;
    readonly statuses: Readonly<Record<'asked' | 'granted' | 'declined', string>>;
  };
  readonly settings: {
    readonly title: string;
    readonly lead: string;
    readonly grace: string;
    readonly graceHint: (least: number, most: number) => string;
    readonly graceInvalid: (least: number, most: number) => string;
    readonly mostLeaveDays: string;
    readonly mostLeaveDaysHint: (least: number, most: number) => string;
    readonly mostLeaveDaysInvalid: (least: number, most: number) => string;
    readonly roles: string;
    readonly rolesLead: string;
    readonly roleLabel: string;
    readonly department: string;
    readonly departmentHint: string;
    readonly addRole: string;
    readonly removeRole: string;
    readonly leaveKinds: string;
    readonly leaveKindsHint: string;
    readonly leaveKindsEmpty: string;
    readonly lineWords: { readonly line: (n: number) => string; readonly remove: (n: number) => string; readonly add: string };
    readonly correctionReasons: string;
    readonly correctionReasonsHint: string;
    readonly correctionReasonsEmpty: string;
    readonly reasonLineWords: { readonly line: (n: number) => string; readonly remove: (n: number) => string; readonly add: string };
    readonly namedTwice: string;
    readonly save: string;
    readonly saved: string;
    readonly place: string;
    readonly placeLead: string;
    readonly placeSet: (latitude: string, longitude: string, radius: number) => string;
    readonly placeUnset: string;
    readonly radius: string;
    readonly radiusHint: (least: number, most: number) => string;
    readonly radiusInvalid: (least: number, most: number) => string;
    readonly useHere: string;
    readonly locating: string;
    readonly noReading: string;
    readonly placeSaved: string;
  };
}

const en: OfficeStrings = {
  common: {
    outlet: 'Outlet',
    crewMember: 'Crew member',
    unnamed: 'No name',
    keep: 'Keep',
    saving: 'Saving…',
    failed: 'That did not go through. Please try again.',
    loadFailed: 'Could not load the roster. Please try again.',
    noOutlets: 'You manage no outlet yet.',
    timeRange: (from, to) => `${from} to ${to}`,
  },
  plan: {
    title: 'Roster',
    lead: 'Plan the week’s shifts, then publish them. Crew see a shift in the staff app only once it is published.',
    weekOf: 'Week starting',
    day: 'Day',
    time: 'Time',
    role: 'Role',
    status: 'Status',
    draft: 'Draft',
    published: 'Published',
    uncovered: 'Uncovered',
    none: 'No shifts this week yet.',
    noRole: 'No role',
    add: 'Add shift',
    adding: 'Adding…',
    date: 'Day',
    startsAt: 'Starts',
    endsAt: 'Ends',
    timeInvalid: 'Pick a time.',
    noCrew: 'Nobody works at this outlet yet. Approve crew on the Crew page first.',
    added: 'Shift added as a draft.',
    remove: 'Remove',
    askRemove: (name, day) => `Remove ${name}’s shift on ${day}? If it was published, it leaves their staff app.`,
    removed: 'Shift removed.',
    publish: 'Publish this week',
    publishing: 'Publishing…',
    publishLead: (drafts) => (drafts === 1 ? '1 draft shift this week is not published yet.' : `${String(drafts)} draft shifts this week are not published yet.`),
    publishedWeek: (count) => (count === 1 ? '1 shift published.' : `${String(count)} shifts published.`),
    nothingToPublish: 'Every shift this week is published already.',
  },
  attendance: {
    title: 'Attendance',
    lead: 'Every clock-in and clock-out, how late, and whether the phone was at the outlet. Correct a time with a reason and, if needed, a note.',
    from: 'From',
    to: 'To',
    clockedIn: 'In',
    clockedOut: 'Out',
    stillIn: 'Still in',
    late: (minutes) => `${String(minutes)} min late`,
    onTime: 'On time',
    timing: 'Timing',
    place: 'Phone',
    places: { here: 'At the outlet', away: 'Away from the outlet', 'no reading': 'No location', 'no place set': 'Outlet place not set' },
    noShift: 'No shift',
    corrected: (reason) => `Corrected: ${reason}`,
    none: 'No attendance in these days.',
    correct: 'Correct',
    correctTitle: (name) => `Correct ${name}’s times`,
    newIn: 'Clocked in at',
    newOut: 'Clocked out at',
    reason: 'Reason',
    reasonHint: 'Crew and owners see it with the change. Set the reasons in roster settings.',
    note: 'Note',
    noteHint: 'Optional. Only managers read it, on a tap, and it can be erased.',
    unknownReason: 'That reason is no longer in the roster settings. Pick another.',
    showNote: 'Show note',
    noteFailed: 'The note could not be shown. Try again.',
    eraseNote: 'Erase note',
    askErase: (name) => `Erase the note on ${name}'s correction for good? The correction stays.`,
    noteErased: 'Note erased.',
    timeMissing: 'Pick a date and time.',
    outBeforeIn: 'The clock-out is before the clock-in.',
    save: 'Save correction',
    cancel: 'Cancel',
    saved: 'Correction saved.',
  },
  requests: {
    title: 'Leave and swaps',
    lead: 'Grant or decline leave, and approve or refuse shift swaps your crew agreed between them.',
    leave: 'Leave waiting for you',
    noLeave: 'No leave is waiting.',
    kind: 'Kind',
    days: 'Days',
    note: 'Note',
    showNote: 'Show note',
    noteFailed: 'The note could not be shown. Try again.',
    eraseNote: 'Erase note',
    askErase: (name) => `Erase ${name}'s note for good? The request stays.`,
    noteErased: 'Note erased.',
    grant: 'Grant',
    askGrant: (name) => `Grant ${name}’s leave?`,
    granted: 'Leave granted.',
    decline: 'Decline',
    askDecline: (name) => `Decline ${name}’s leave?`,
    declined: 'Leave declined.',
    swaps: 'Swaps waiting for you',
    noSwaps: 'No swap is waiting.',
    shift: 'Shift',
    from: 'From',
    to: 'To',
    approve: 'Approve',
    askApprove: (from, to) => `Move this shift from ${from} to ${to}?`,
    approved: 'Swap approved. The shift moved.',
    refuse: 'Refuse',
    askRefuse: (from, to) => `Refuse the swap from ${from} to ${to}? The shift stays with ${from}.`,
    refused: 'Swap refused.',
    decided: 'Decided',
    statuses: { asked: 'Waiting', granted: 'Granted', declined: 'Declined' },
  },
  settings: {
    title: 'Roster settings',
    lead: 'How late counts as late, the roles on a shift, the kinds of leave crew can ask for, the reasons for correcting a clock time, and where each outlet clocks in.',
    grace: 'Minutes before a clock-in is late',
    graceHint: (least, most) => `From ${String(least)} to ${String(most)}.`,
    graceInvalid: (least, most) => `A whole number from ${String(least)} to ${String(most)}.`,
    mostLeaveDays: 'Most days one leave request covers',
    mostLeaveDaysHint: (least, most) => `From ${String(least)} to ${String(most)}.`,
    mostLeaveDaysInvalid: (least, most) => `A whole number from ${String(least)} to ${String(most)}.`,
    roles: 'Roles',
    rolesLead: 'A role can name the kitchen station whose ticket times measure that shift.',
    roleLabel: 'Role',
    department: 'Kitchen station',
    departmentHint: 'As the kitchen display names it. Leave empty for a role outside the kitchen.',
    addRole: 'Add a role',
    removeRole: 'Remove',
    leaveKinds: 'Kinds of leave',
    leaveKindsHint: 'What crew pick when they ask for leave.',
    leaveKindsEmpty: 'Give at least one kind of leave.',
    lineWords: { line: (n) => `Kind ${String(n)}`, remove: (n) => `Remove kind ${String(n)}`, add: 'Add a kind' },
    correctionReasons: 'Reasons for correcting a clock time',
    correctionReasonsHint: 'What a manager picks when they correct a clock-in or clock-out.',
    correctionReasonsEmpty: 'Give at least one reason.',
    reasonLineWords: { line: (n) => `Reason ${String(n)}`, remove: (n) => `Remove reason ${String(n)}`, add: 'Add a reason' },
    namedTwice: 'A name is there twice.',
    save: 'Save settings',
    saved: 'Settings saved.',
    place: 'Clock-in place',
    placeLead: 'Stand at the outlet and use this device’s location. A clock-in from farther than the radius is marked away, never refused.',
    placeSet: (latitude, longitude, radius) => `Set at ${latitude}, ${longitude}, within ${String(radius)} m.`,
    placeUnset: 'Not set yet: clock-ins at this outlet are marked “outlet place not set”.',
    radius: 'Radius in metres',
    radiusHint: (least, most) => `From ${String(least)} to ${String(most)}.`,
    radiusInvalid: (least, most) => `A whole number from ${String(least)} to ${String(most)}.`,
    useHere: 'Use this device’s location',
    locating: 'Finding the location…',
    noReading: 'This device gave no location. Allow location for this site and try again.',
    placeSaved: 'Clock-in place saved.',
  },
};

const zh: OfficeStrings = {
  common: {
    outlet: '门店',
    crewMember: '员工',
    unnamed: '无姓名',
    keep: '保留',
    saving: '正在保存…',
    failed: '操作未完成。请再试一次。',
    loadFailed: '无法载入排班。请再试一次。',
    noOutlets: '你还没有管理任何门店。',
    timeRange: (from, to) => `${from} 至 ${to}`,
  },
  plan: {
    title: '排班',
    lead: '规划本周班次，然后发布。班次发布后员工才会在员工应用中看到。',
    weekOf: '本周开始日期',
    day: '日期',
    time: '时间',
    role: '岗位',
    status: '状态',
    draft: '草稿',
    published: '已发布',
    uncovered: '无人当班',
    none: '本周还没有班次。',
    noRole: '无岗位',
    add: '添加班次',
    adding: '正在添加…',
    date: '日期',
    startsAt: '开始',
    endsAt: '结束',
    timeInvalid: '请选择时间。',
    noCrew: '这个门店还没有员工。请先在员工页面批准员工。',
    added: '班次已添加为草稿。',
    remove: '删除',
    askRemove: (name, day) => `删除 ${name} 在 ${day} 的班次？如果已发布，它会从员工应用中移除。`,
    removed: '班次已删除。',
    publish: '发布本周',
    publishing: '正在发布…',
    publishLead: (drafts) => `本周有 ${String(drafts)} 个草稿班次尚未发布。`,
    publishedWeek: (count) => `已发布 ${String(count)} 个班次。`,
    nothingToPublish: '本周所有班次都已发布。',
  },
  attendance: {
    title: '考勤',
    lead: '每次打卡上下班、迟到多久、手机是否在门店。可附原因和备注更正时间。',
    from: '从',
    to: '至',
    clockedIn: '上班',
    clockedOut: '下班',
    stillIn: '仍在上班',
    late: (minutes) => `迟到 ${String(minutes)} 分钟`,
    onTime: '准时',
    timing: '准时情况',
    place: '手机',
    places: { here: '在门店', away: '不在门店', 'no reading': '无位置', 'no place set': '门店位置未设定' },
    noShift: '无班次',
    corrected: (reason) => `已更正：${reason}`,
    none: '这些日期没有考勤记录。',
    correct: '更正',
    correctTitle: (name) => `更正 ${name} 的时间`,
    newIn: '上班时间',
    newOut: '下班时间',
    reason: '原因',
    reasonHint: '员工和老板会看到这项更改和原因。原因在排班设置中设定。',
    note: '备注',
    noteHint: '可选。只有经理点按后才能查看，并且可以删除。',
    unknownReason: '这个原因已不在排班设置中，请另选一个。',
    showNote: '查看备注',
    noteFailed: '无法显示备注，请重试。',
    eraseNote: '删除备注',
    askErase: (name) => `永久删除 ${name} 更正记录上的备注？更正会保留。`,
    noteErased: '备注已删除。',
    timeMissing: '请选择日期和时间。',
    outBeforeIn: '下班时间早于上班时间。',
    save: '保存更正',
    cancel: '取消',
    saved: '更正已保存。',
  },
  requests: {
    title: '请假和换班',
    lead: '批准或拒绝请假，以及批准或拒绝员工之间已同意的换班。',
    leave: '等待你处理的请假',
    noLeave: '没有等待处理的请假。',
    kind: '类型',
    days: '日期',
    note: '备注',
    showNote: '查看备注',
    noteFailed: '无法显示备注，请重试。',
    eraseNote: '删除备注',
    askErase: (name) => `永久删除 ${name} 的备注？请假申请会保留。`,
    noteErased: '备注已删除。',
    grant: '批准',
    askGrant: (name) => `批准 ${name} 的请假？`,
    granted: '请假已批准。',
    decline: '拒绝',
    askDecline: (name) => `拒绝 ${name} 的请假？`,
    declined: '请假已拒绝。',
    swaps: '等待你处理的换班',
    noSwaps: '没有等待处理的换班。',
    shift: '班次',
    from: '原员工',
    to: '接班员工',
    approve: '批准',
    askApprove: (from, to) => `把这个班次从 ${from} 换给 ${to}？`,
    approved: '换班已批准，班次已转移。',
    refuse: '拒绝',
    askRefuse: (from, to) => `拒绝从 ${from} 换给 ${to}？班次仍由 ${from} 负责。`,
    refused: '换班已拒绝。',
    decided: '已处理',
    statuses: { asked: '等待中', granted: '已批准', declined: '已拒绝' },
  },
  settings: {
    title: '排班设置',
    lead: '多晚算迟到、班次的岗位、员工可申请的假期类型、更正打卡时间的原因，以及各门店的打卡位置。',
    grace: '打卡多少分钟后算迟到',
    graceHint: (least, most) => `${String(least)} 到 ${String(most)}。`,
    graceInvalid: (least, most) => `请输入 ${String(least)} 到 ${String(most)} 之间的整数。`,
    mostLeaveDays: '每次请假最多天数',
    mostLeaveDaysHint: (least, most) => `${String(least)} 到 ${String(most)}。`,
    mostLeaveDaysInvalid: (least, most) => `请输入 ${String(least)} 到 ${String(most)} 之间的整数。`,
    roles: '岗位',
    rolesLead: '岗位可以指定一个厨房工作站，用它的出餐时间衡量该班次。',
    roleLabel: '岗位',
    department: '厨房工作站',
    departmentHint: '按厨房显示屏上的名称填写。厨房以外的岗位请留空。',
    addRole: '添加岗位',
    removeRole: '删除',
    leaveKinds: '假期类型',
    leaveKindsHint: '员工申请请假时可选择的类型。',
    leaveKindsEmpty: '至少需要一种假期类型。',
    lineWords: { line: (n) => `类型 ${String(n)}`, remove: (n) => `删除类型 ${String(n)}`, add: '添加类型' },
    correctionReasons: '更正打卡时间的原因',
    correctionReasonsHint: '经理更正上班或下班打卡时可选择的原因。',
    correctionReasonsEmpty: '至少需要一个原因。',
    reasonLineWords: { line: (n) => `原因 ${String(n)}`, remove: (n) => `删除原因 ${String(n)}`, add: '添加原因' },
    namedTwice: '有名称重复了。',
    save: '保存设置',
    saved: '设置已保存。',
    place: '打卡位置',
    placeLead: '站在门店使用这台设备的位置。超出半径的打卡会标记为不在门店，但不会被拒绝。',
    placeSet: (latitude, longitude, radius) => `设定于 ${latitude}, ${longitude}，半径 ${String(radius)} 米。`,
    placeUnset: '尚未设定：这个门店的打卡会标记为“门店位置未设定”。',
    radius: '半径（米）',
    radiusHint: (least, most) => `${String(least)} 到 ${String(most)}。`,
    radiusInvalid: (least, most) => `请输入 ${String(least)} 到 ${String(most)} 之间的整数。`,
    useHere: '使用这台设备的位置',
    locating: '正在获取位置…',
    noReading: '这台设备没有提供位置。请允许此网站使用位置后再试。',
    placeSaved: '打卡位置已保存。',
  },
};

const ms: OfficeStrings = {
  common: {
    outlet: 'Restoran',
    crewMember: 'Krew',
    unnamed: 'Tiada nama',
    keep: 'Kekalkan',
    saving: 'Menyimpan…',
    failed: 'Tindakan itu tidak berjaya. Sila cuba lagi.',
    loadFailed: 'Tidak dapat memuatkan jadual. Sila cuba lagi.',
    noOutlets: 'Anda belum mengurus mana-mana restoran.',
    timeRange: (from, to) => `${from} hingga ${to}`,
  },
  plan: {
    title: 'Jadual syif',
    lead: 'Rancang syif minggu ini, kemudian terbitkan. Krew hanya melihat syif dalam aplikasi staf selepas ia diterbitkan.',
    weekOf: 'Minggu bermula',
    day: 'Hari',
    time: 'Masa',
    role: 'Peranan',
    status: 'Status',
    draft: 'Draf',
    published: 'Diterbitkan',
    uncovered: 'Tiada pengganti',
    none: 'Belum ada syif minggu ini.',
    noRole: 'Tiada peranan',
    add: 'Tambah syif',
    adding: 'Menambah…',
    date: 'Hari',
    startsAt: 'Mula',
    endsAt: 'Tamat',
    timeInvalid: 'Pilih masa.',
    noCrew: 'Belum ada krew di restoran ini. Luluskan krew di halaman Krew dahulu.',
    added: 'Syif ditambah sebagai draf.',
    remove: 'Buang',
    askRemove: (name, day) => `Buang syif ${name} pada ${day}? Jika sudah diterbitkan, ia hilang dari aplikasi staf mereka.`,
    removed: 'Syif dibuang.',
    publish: 'Terbitkan minggu ini',
    publishing: 'Menerbitkan…',
    publishLead: (drafts) => `${String(drafts)} syif draf minggu ini belum diterbitkan.`,
    publishedWeek: (count) => `${String(count)} syif diterbitkan.`,
    nothingToPublish: 'Semua syif minggu ini sudah diterbitkan.',
  },
  attendance: {
    title: 'Kehadiran',
    lead: 'Setiap masuk dan keluar kerja, berapa lewat, dan sama ada telefon berada di restoran. Betulkan masa dengan sebab dan, jika perlu, nota.',
    from: 'Dari',
    to: 'Hingga',
    clockedIn: 'Masuk',
    clockedOut: 'Keluar',
    stillIn: 'Masih bekerja',
    late: (minutes) => `Lewat ${String(minutes)} minit`,
    onTime: 'Tepat masa',
    timing: 'Ketepatan masa',
    place: 'Telefon',
    places: { here: 'Di restoran', away: 'Jauh dari restoran', 'no reading': 'Tiada lokasi', 'no place set': 'Lokasi restoran belum ditetapkan' },
    noShift: 'Tiada syif',
    corrected: (reason) => `Dibetulkan: ${reason}`,
    none: 'Tiada kehadiran pada hari-hari ini.',
    correct: 'Betulkan',
    correctTitle: (name) => `Betulkan masa ${name}`,
    newIn: 'Masuk kerja pada',
    newOut: 'Keluar kerja pada',
    reason: 'Sebab',
    reasonHint: 'Krew dan pemilik melihatnya bersama perubahan. Tetapkan sebab dalam tetapan jadual.',
    note: 'Nota',
    noteHint: 'Pilihan. Hanya pengurus membacanya, dengan satu ketikan, dan ia boleh dipadam.',
    unknownReason: 'Sebab itu tiada lagi dalam tetapan jadual. Pilih yang lain.',
    showNote: 'Lihat nota',
    noteFailed: 'Nota tidak dapat dipaparkan. Cuba lagi.',
    eraseNote: 'Padam nota',
    askErase: (name) => `Padam nota pada pembetulan ${name} untuk selamanya? Pembetulan kekal.`,
    noteErased: 'Nota dipadam.',
    timeMissing: 'Pilih tarikh dan masa.',
    outBeforeIn: 'Masa keluar sebelum masa masuk.',
    save: 'Simpan pembetulan',
    cancel: 'Batal',
    saved: 'Pembetulan disimpan.',
  },
  requests: {
    title: 'Cuti dan tukar syif',
    lead: 'Luluskan atau tolak cuti, dan luluskan atau tolak pertukaran syif yang dipersetujui antara krew.',
    leave: 'Cuti menunggu anda',
    noLeave: 'Tiada cuti menunggu.',
    kind: 'Jenis',
    days: 'Hari',
    note: 'Nota',
    showNote: 'Lihat nota',
    noteFailed: 'Nota tidak dapat dipaparkan. Cuba lagi.',
    eraseNote: 'Padam nota',
    askErase: (name) => `Padam nota ${name} untuk selamanya? Permohonan kekal.`,
    noteErased: 'Nota dipadam.',
    grant: 'Luluskan',
    askGrant: (name) => `Luluskan cuti ${name}?`,
    granted: 'Cuti diluluskan.',
    decline: 'Tolak',
    askDecline: (name) => `Tolak cuti ${name}?`,
    declined: 'Cuti ditolak.',
    swaps: 'Pertukaran menunggu anda',
    noSwaps: 'Tiada pertukaran menunggu.',
    shift: 'Syif',
    from: 'Daripada',
    to: 'Kepada',
    approve: 'Luluskan',
    askApprove: (from, to) => `Pindahkan syif ini daripada ${from} kepada ${to}?`,
    approved: 'Pertukaran diluluskan. Syif dipindahkan.',
    refuse: 'Tolak',
    askRefuse: (from, to) => `Tolak pertukaran daripada ${from} kepada ${to}? Syif kekal dengan ${from}.`,
    refused: 'Pertukaran ditolak.',
    decided: 'Diputuskan',
    statuses: { asked: 'Menunggu', granted: 'Diluluskan', declined: 'Ditolak' },
  },
  settings: {
    title: 'Tetapan jadual',
    lead: 'Bila dikira lewat, peranan dalam syif, jenis cuti yang boleh dimohon krew, sebab membetulkan masa kehadiran, dan lokasi masuk kerja setiap restoran.',
    grace: 'Minit sebelum masuk kerja dikira lewat',
    graceHint: (least, most) => `Dari ${String(least)} hingga ${String(most)}.`,
    graceInvalid: (least, most) => `Nombor bulat dari ${String(least)} hingga ${String(most)}.`,
    mostLeaveDays: 'Paling banyak hari bagi satu permohonan cuti',
    mostLeaveDaysHint: (least, most) => `Dari ${String(least)} hingga ${String(most)}.`,
    mostLeaveDaysInvalid: (least, most) => `Nombor bulat dari ${String(least)} hingga ${String(most)}.`,
    roles: 'Peranan',
    rolesLead: 'Peranan boleh menamakan stesen dapur yang masa tiketnya mengukur syif itu.',
    roleLabel: 'Peranan',
    department: 'Stesen dapur',
    departmentHint: 'Seperti nama pada paparan dapur. Biarkan kosong untuk peranan di luar dapur.',
    addRole: 'Tambah peranan',
    removeRole: 'Buang',
    leaveKinds: 'Jenis cuti',
    leaveKindsHint: 'Apa yang dipilih krew apabila memohon cuti.',
    leaveKindsEmpty: 'Berikan sekurang-kurangnya satu jenis cuti.',
    lineWords: { line: (n) => `Jenis ${String(n)}`, remove: (n) => `Buang jenis ${String(n)}`, add: 'Tambah jenis' },
    correctionReasons: 'Sebab membetulkan masa kehadiran',
    correctionReasonsHint: 'Apa yang dipilih pengurus apabila membetulkan masa masuk atau keluar kerja.',
    correctionReasonsEmpty: 'Berikan sekurang-kurangnya satu sebab.',
    reasonLineWords: { line: (n) => `Sebab ${String(n)}`, remove: (n) => `Buang sebab ${String(n)}`, add: 'Tambah sebab' },
    namedTwice: 'Ada nama yang berulang.',
    save: 'Simpan tetapan',
    saved: 'Tetapan disimpan.',
    place: 'Lokasi masuk kerja',
    placeLead: 'Berdiri di restoran dan gunakan lokasi peranti ini. Masuk kerja dari luar radius ditanda jauh, tidak pernah ditolak.',
    placeSet: (latitude, longitude, radius) => `Ditetapkan di ${latitude}, ${longitude}, dalam ${String(radius)} m.`,
    placeUnset: 'Belum ditetapkan: masuk kerja di restoran ini ditanda “lokasi restoran belum ditetapkan”.',
    radius: 'Radius dalam meter',
    radiusHint: (least, most) => `Dari ${String(least)} hingga ${String(most)}.`,
    radiusInvalid: (least, most) => `Nombor bulat dari ${String(least)} hingga ${String(most)}.`,
    useHere: 'Gunakan lokasi peranti ini',
    locating: 'Mencari lokasi…',
    noReading: 'Peranti ini tidak memberi lokasi. Benarkan lokasi untuk laman ini dan cuba lagi.',
    placeSaved: 'Lokasi masuk kerja disimpan.',
  },
};

export const office: OfficeStrings = byLocale({ en, zh, ms });
