import { byLocale } from '@makan/command-center/kit';
import type { CHECK_FINDINGS, PAID_BY, PaymentAlertWhat, ReceiptPrinting, SEEN_ON } from '../domain/values.ts';

/** Every word the feature's pages show, one object per locale of the same type. */
export interface BillAndReceiptStrings {
  readonly alerts: {
    readonly title: string;
    readonly lead: string;
    readonly none: string;
    readonly loadFailed: string;
    readonly columns: { readonly what: string; readonly kiosk: string; readonly buzzer: string; readonly amount: string; readonly started: string; readonly invoice: string; readonly check: string };
    readonly what: Readonly<Record<PaymentAlertWhat, string>>;
    /** `order ended` after one failed payment (an outlet limit of 1). */
    readonly orderEndedOne: string;
    /** The manager's terminal check of a stuck payment: what the card terminal shows (`record terminal check`). */
    readonly terminalCheck: {
      readonly open: string;
      readonly title: string;
      readonly lead: string;
      readonly finding: string;
      readonly findings: Readonly<Record<(typeof CHECK_FINDINGS)[number], string>>;
      readonly paidBy: string;
      readonly paidByChoices: Readonly<Record<(typeof PAID_BY)[number], string>>;
      readonly invoice: string;
      readonly invoiceHint: string;
      readonly voidInvoiceHint: string;
      readonly approvalCode: string;
      readonly approvalCodeHint: string;
      readonly seenOn: string;
      readonly seenOnChoices: Readonly<Record<(typeof SEEN_ON)[number], string>>;
      readonly badInvoice: string;
      readonly badCode: string;
      readonly submit: string;
      readonly sending: string;
      /** `{kiosk}`: where the order went. */
      readonly sent: string;
      readonly failed: string;
      readonly approvalCodeRequired: string;
      readonly unknownStation: string;
      readonly outsideYourOutlets: string;
    };
  };
  /** Home's Payments section (the needs-attention slot): each payment alert as one line, linking to Payment alerts. */
  readonly home: {
    /** The section's name, said when it could not be read. */
    readonly label: string;
    readonly title: Readonly<Record<PaymentAlertWhat, string>>;
    /** Where and how much: the kiosk, the buzzer and the amount. */
    readonly line: (kiosk: string, buzzer: number, amount: string) => string;
    /** `order ended`: the line, then how many failed payments the order took. */
    readonly tries: (line: string, tries: number) => string;
    readonly open: string;
  };
  readonly settings: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly columns: { readonly outlet: string; readonly limit: string };
    readonly outlet: string;
    readonly limit: string;
    readonly limitHelp: string;
    readonly change: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly failed: string;
    readonly unknownOutlet: string;
    readonly tries: (count: number) => string;
    /** When an outlet's kiosks print receipts (`set receipt printing`). */
    readonly receipts: {
      readonly column: string;
      readonly change: string;
      readonly help: string;
      readonly printing: string;
      readonly saved: string;
      readonly choice: Readonly<Record<ReceiptPrinting, string>>;
    };
  };
  readonly orders: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly columns: { readonly outlet: string; readonly withoutABowl: string; readonly minimum: string; readonly idle: string };
    readonly allowed: string;
    readonly notAllowed: string;
    /** A weight as the page shows it, its digits written for the market: "50 g", "2,000 g". */
    readonly grams: (digits: string) => string;
    readonly change: string;
    readonly changeLead: string;
    readonly outlet: string;
    readonly minimum: string;
    readonly minimumHint: (least: string, most: string) => string;
    readonly minimumRange: (least: string, most: string) => string;
    /** An outlet's kiosk idle times as the table shows them: "45 s, then 20 s". */
    readonly idleTimes: (askAfter: string, countdown: string) => string;
    readonly askAfter: string;
    readonly askAfterHint: (least: string, most: string) => string;
    readonly countdown: string;
    readonly countdownHint: (least: string, most: string) => string;
    readonly secondsRange: (least: string, most: string) => string;
    readonly allow: string;
    readonly allowHint: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly failed: string;
    readonly unknownOutlet: string;
    readonly outsideOutlets: string;
    /** After a refusal, when the page's other changes were saved. */
    readonly othersSaved: (why: string) => string;
  };
  /** The refunds page: recent bills, and a manager recording a refund on one (`record refund`). */
  readonly refunds: {
    readonly title: string;
    readonly lead: string;
    readonly none: string;
    readonly loadFailed: string;
    readonly columns: { readonly receipt: string; readonly issued: string; readonly collected: string; readonly refunded: string };
    readonly record: string;
    readonly recordLead: string;
    readonly bill: string;
    readonly billChoice: (receipt: string, collected: string) => string;
    readonly allRefunded: string;
    readonly notRefunded: string;
    /** A weighed bowl goes back whole: "All 486 g". */
    readonly wholeBowl: (grams: string) => string;
    readonly alreadyRefunded: (name: string) => string;
    readonly reason: string;
    readonly madeAt: string;
    readonly madeAtChoices: { readonly terminal: string; readonly 'acquirer site': string };
    readonly terminalInvoice: string;
    readonly terminalInvoiceHint: string;
    readonly terminalInvoiceProblem: string;
    readonly reference: string;
    readonly referenceHint: string;
    readonly referenceProblem: string;
    readonly pickALine: string;
    /** What the refund pays back, replayed from the bill: "RM3.50 goes back". */
    readonly goesBack: (money: string) => string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly failed: string;
    readonly refused: Readonly<Record<'unknown outlet' | 'unknown bill' | 'unknown refund reason' | 'nothing collected' | 'unknown line' | 'line named twice' | 'line already refunded' | 'part of a weighed bowl' | 'more than the line holds' | 'outside your outlets', string>>;
    readonly history: string;
    readonly historyColumns: { readonly at: string; readonly amount: string; readonly reason: string; readonly madeAt: string; readonly by: string };
    readonly you: string;
    readonly anotherManager: string;
  };
  /** The refund reason list's settings page (`set refund reasons`). */
  readonly refundReasons: {
    readonly title: string;
    readonly lead: string;
    readonly loadFailed: string;
    readonly legend: string;
    readonly hint: (most: string, chars: string) => string;
    readonly line: (n: number) => string;
    readonly remove: (n: number) => string;
    readonly add: string;
    readonly onlyOwner: string;
    readonly save: string;
    readonly saving: string;
    readonly saved: string;
    readonly failed: string;
    readonly needOne: string;
    readonly namedTwice: (reason: string) => string;
  };
}

const en: BillAndReceiptStrings = {
  alerts: {
    title: 'Payment alerts',
    lead: 'Card and QR payments on the kiosks that need a manager, newest first, as the kiosks upload them.',
    none: 'No card or QR payment needs a manager.',
    loadFailed: 'Could not load the payment alerts.',
    columns: { what: 'Alert', kiosk: 'Kiosk', buzzer: 'Buzzer', amount: 'Amount', started: 'Started', invoice: 'Terminal invoice', check: 'Close' },
    what: {
      'answer not recorded': 'Terminal answer not recorded: check the terminal slip, a bill or a void is owed',
      parked: 'Waiting for the terminal to answer: if the diner is waiting, check the terminal slip',
      'check the terminal': 'Payment stopped: check the terminal slip',
      'charged, no order': 'Charged with no order: void it at the terminal, then record the void',
      'void at the terminal': 'Void waiting at the terminal',
      'void not done': 'Void not done: still owed',
      'check the void': 'Voided sale differs: check the slip',
      'order ended': '{kiosk}, buzzer {buzzer}, {amount}: the diner could not pay after {tries} tries. Check on them.',
    },
    orderEndedOne: '{kiosk}, buzzer {buzzer}, {amount}: the diner could not pay after 1 try. Check on them.',
    terminalCheck: {
      open: 'Close',
      title: 'Close a stuck payment',
      lead: "Find the sale on the card terminal: its receipt, transaction history or batch report. Record what it shows. You never enter an amount: a paid sale is for the amount the kiosk asked.",
      finding: 'What the terminal shows',
      findings: { approved: 'Paid', 'not charged': 'Not charged', 'voided by hand': 'Voided at the terminal' },
      paidBy: 'Paid by',
      paidByChoices: { card: 'Card', wallet: 'Wallet (QR)' },
      invoice: 'Invoice number',
      invoiceHint: "INV on the terminal's receipt.",
      voidInvoiceHint: "INV on the terminal's void receipt: the sale it voided.",
      approvalCode: 'Approval code',
      approvalCodeHint: "APPR CODE on the terminal's receipt. A wallet payment has none.",
      seenOn: 'Read from',
      seenOnChoices: { receipt: 'Terminal receipt', 'transaction history': 'Transaction history', 'batch report': 'Batch report' },
      badInvoice: 'Enter the invoice number as printed: digits and capital letters, up to 20.',
      badCode: 'Enter the approval code as printed: up to 8 characters.',
      submit: 'Close payment',
      sending: 'Sending',
      sent: 'Sent to {kiosk}. The alert clears once the kiosk records it.',
      failed: 'Could not close it. Try again.',
      approvalCodeRequired: "Enter the approval code from the terminal's receipt.",
      unknownStation: 'This kiosk is no longer at the outlet.',
      outsideYourOutlets: 'This payment was made at an outlet you do not manage.',
    },
  },
  home: {
    label: 'Payments',
    title: {
      'answer not recorded': 'Answer not recorded',
      parked: 'Waiting for terminal',
      'check the terminal': 'Payment stopped',
      'charged, no order': 'Charged, no order',
      'void at the terminal': 'Void waiting',
      'void not done': 'Void not done',
      'check the void': 'Check the void',
      'order ended': 'Diner could not pay',
    },
    line: (kiosk, buzzer, amount) => `${kiosk} · buzzer\u00a0${String(buzzer)} · ${amount}`,
    tries: (line, tries) => `${line} · ${String(tries)}\u00a0${tries === 1 ? 'try' : 'tries'}`,
    open: 'Open',
  },
  settings: {
    title: 'Payment settings',
    lead: "How many failed payments end an order at each outlet. A failed payment is a declined card or QR, or nothing shown at the terminal. The outlet's kiosks use a new limit from the next payment.",
    loadFailed: 'Could not load the payment settings.',
    columns: { outlet: 'Outlet', limit: 'Order ends after' },
    outlet: 'Outlet',
    limit: 'Failed payments that end an order',
    limitHelp: 'From 1 to 10. Until you set it, an outlet uses 3.',
    change: "Change an outlet's limit",
    save: 'Save',
    saving: 'Saving',
    saved: 'Saved. The kiosks use it from the next payment.',
    failed: 'Could not save. Try again.',
    unknownOutlet: 'This outlet is not in the group any more.',
    tries: (count) => (count === 1 ? '1 failed payment' : `${String(count)} failed payments`),
    receipts: {
      column: 'Receipts',
      change: 'When kiosks print receipts',
      help: 'Every bill prints its receipt as the diner pays, with the QR to collect cashback. When staff ask, nothing prints until staff reprint it. Until you set it, an outlet prints every bill.',
      printing: 'Print receipts',
      saved: 'Saved. The kiosks use it from the next bill.',
      choice: { 'every bill': 'For every bill', 'when staff ask': 'Only when staff ask' },
    },
  },
  orders: {
    title: 'Order settings',
    lead: "What each outlet's kiosks take in an order. A change takes effect on the kiosks within a minute.",
    loadFailed: 'Could not load the order settings.',
    columns: { outlet: 'Outlet', withoutABowl: 'Orders without a bowl', minimum: 'Minimum bowl', idle: 'Kiosk idle times' },
    allowed: 'Allowed',
    notAllowed: 'Not allowed',
    grams: (digits) => `${digits} g`,
    change: "Change an outlet's settings",
    changeLead: 'Pick the outlet, change what you need, then save.',
    outlet: 'Outlet',
    minimum: 'Minimum bowl (g)',
    minimumHint: (least, most) => `The kiosk asks the customer to add more below this weight, and never charges a minimum. From ${least} to ${most} g.`,
    minimumRange: (least, most) => `Enter a whole number of grams from ${least} to ${most}.`,
    idleTimes: (askAfter, countdown) => `${askAfter} s, then ${countdown} s`,
    askAfter: 'Ask to continue after (seconds)',
    askAfterHint: (least, most) => `When an order sits this long with no touch, scan or new weight, the kiosk asks "Would you like to continue?". From ${least} to ${most} seconds.`,
    countdown: 'Countdown before the order ends (seconds)',
    countdownHint: (least, most) => `The question counts down this long, then the order ends with nothing charged. From ${least} to ${most} seconds.`,
    secondsRange: (least, most) => `Enter a whole number of seconds from ${least} to ${most}.`,
    allow: 'Allow orders without a bowl',
    allowHint: 'When allowed, a customer can order only drinks or snacks. When not allowed, the kiosk asks for a bowl first.',
    save: 'Save',
    saving: 'Saving',
    saved: 'Saved. It takes effect on the kiosks within a minute.',
    failed: 'Could not save. Try again.',
    unknownOutlet: 'This outlet is not in the group any more.',
    outsideOutlets: 'This outlet is not one of yours, so you cannot change its settings.',
    othersSaved: (why) => `${why} Your other changes were saved.`,
  },
  refunds: {
    title: 'Refunds',
    lead: "Record a refund made on the card terminal or in the acquirer's site, against the bill it repays. The amount comes from the bill, and the bill and its receipt number stay as they are.",
    none: 'No bills from the kiosks yet.',
    loadFailed: 'Could not load the bills.',
    columns: { receipt: 'Receipt', issued: 'Paid', collected: 'Collected', refunded: 'Refunded' },
    record: 'Record a refund',
    recordLead: 'Pick the bill, the lines the customer got their money back for, and the reason.',
    bill: 'Bill',
    billChoice: (receipt, collected) => `${receipt}, ${collected}`,
    allRefunded: 'Every line of this bill has been refunded.',
    notRefunded: 'Not refunded',
    wholeBowl: (grams) => `All ${grams} g`,
    alreadyRefunded: (name) => `${name}: refunded`,
    reason: 'Reason',
    madeAt: 'Where the money went back',
    madeAtChoices: { terminal: 'On the card terminal', 'acquirer site': "In the acquirer's site" },
    terminalInvoice: "Terminal's invoice number",
    terminalInvoiceHint: "As printed on the terminal's refund slip.",
    terminalInvoiceProblem: 'Enter the invoice number as printed: digits and capital letters only.',
    reference: "Acquirer site's reference",
    referenceHint: 'Letters, digits and dashes, as the site shows it.',
    referenceProblem: 'Enter the reference as shown: letters, digits and dashes only.',
    pickALine: 'Pick at least one line to refund.',
    goesBack: (money) => `${money} goes back`,
    save: 'Record refund',
    saving: 'Recording',
    saved: 'Refund recorded.',
    failed: 'Could not record the refund. Try again.',
    refused: {
      'unknown outlet': 'This outlet is not in the group any more.',
      'unknown bill': 'The cloud does not hold this bill yet.',
      'unknown refund reason': 'This reason is not on the refund reason list any more. Pick another.',
      'nothing collected': 'This bill collected nothing, so there is nothing to refund.',
      'unknown line': 'A line you picked is not on this bill.',
      'line named twice': 'A line was picked twice.',
      'line already refunded': 'A line you picked has already been refunded.',
      'part of a weighed bowl': 'A bowl is refunded whole or not at all.',
      'more than the line holds': 'You picked more than is left of a line.',
      'outside your outlets': 'This bill is from an outlet that is not one of yours.',
    },
    history: 'Refunds of this bill',
    historyColumns: { at: 'Recorded', amount: 'Amount', reason: 'Reason', madeAt: 'Where', by: 'By' },
    you: 'You',
    anotherManager: 'Another manager',
  },
  refundReasons: {
    title: 'Refund reasons',
    lead: 'The reasons a manager picks from when recording a refund.',
    loadFailed: 'Could not load the refund reasons.',
    legend: 'Reasons',
    hint: (most, chars) => `One reason a line, up to ${most} reasons of up to ${chars} characters each.`,
    line: (n) => `Reason ${String(n)}`,
    remove: (n) => `Remove reason ${String(n)}`,
    add: 'Add a reason',
    onlyOwner: 'Only the owner can change this list.',
    save: 'Save',
    saving: 'Saving',
    saved: 'Saved.',
    failed: 'Could not save. Try again.',
    needOne: 'Keep at least one reason.',
    namedTwice: (reason) => `"${reason}" is on the list twice.`,
  },
};

const zh: BillAndReceiptStrings = {
  alerts: {
    title: '付款提醒',
    lead: '自助点餐机上需要店内经理处理的刷卡和二维码付款，最新的在前，按点餐机上传的记录显示。',
    none: '没有需要店内经理处理的刷卡或二维码付款。',
    loadFailed: '无法载入付款提醒。',
    columns: { what: '提醒', kiosk: '点餐机', buzzer: '呼叫器', amount: '金额', started: '开始时间', invoice: '终端单号', check: '处理' },
    what: {
      'answer not recorded': '终端回复未能记录：请查看终端单据，仍需补开账单或撤销交易',
      parked: '正在等待终端回复：如顾客在等，请查看终端单据',
      'check the terminal': '付款已停止：请查看终端单据',
      'charged, no order': '已扣款但没有订单：请在终端撤销，然后记录撤销',
      'void at the terminal': '终端上有待处理的撤销',
      'void not done': '撤销未完成：仍需撤销',
      'check the void': '撤销的交易不符：请查看单据',
      'order ended': '{kiosk}，呼叫器 {buzzer}，{amount}：顾客尝试 {tries} 次仍未能付款。请去看看。',
    },
    orderEndedOne: '{kiosk}，呼叫器 {buzzer}，{amount}：顾客尝试 1 次仍未能付款。请去看看。',
    terminalCheck: {
      open: '处理',
      title: '处理卡住的付款',
      lead: '在刷卡终端上找到这笔交易：终端单据、交易记录或结算报表。记录终端显示的结果。无需输入金额：已付款的交易金额就是点餐机请求的金额。',
      finding: '终端显示',
      findings: { approved: '已付款', 'not charged': '未扣款', 'voided by hand': '已在终端撤销' },
      paidBy: '付款方式',
      paidByChoices: { card: '银行卡', wallet: '电子钱包（二维码）' },
      invoice: '单号',
      invoiceHint: '终端单据上的 INV。',
      voidInvoiceHint: '终端撤销单据上的 INV：被撤销的那笔交易。',
      approvalCode: '授权码',
      approvalCodeHint: '终端单据上的 APPR CODE。电子钱包付款没有授权码。',
      seenOn: '查看位置',
      seenOnChoices: { receipt: '终端单据', 'transaction history': '交易记录', 'batch report': '结算报表' },
      badInvoice: '请按单据输入单号：数字和大写字母，最多 20 位。',
      badCode: '请按单据输入授权码：最多 8 个字符。',
      submit: '处理付款',
      sending: '正在发送',
      sent: '已发送到 {kiosk}。点餐机记录后，此提醒会消失。',
      failed: '处理失败，请重试。',
      approvalCodeRequired: '请输入终端单据上的授权码。',
      unknownStation: '此点餐机已不在该门店。',
      outsideYourOutlets: '此付款来自您不管理的门店。',
    },
  },
  home: {
    label: '付款',
    title: {
      'answer not recorded': '回复未记录',
      parked: '等待终端回复',
      'check the terminal': '付款已停止',
      'charged, no order': '已扣款无订单',
      'void at the terminal': '待撤销',
      'void not done': '撤销未完成',
      'check the void': '核对撤销',
      'order ended': '顾客未能付款',
    },
    line: (kiosk, buzzer, amount) => `${kiosk} · 呼叫器\u00a0${String(buzzer)} · ${amount}`,
    tries: (line, tries) => `${line} · ${String(tries)}\u00a0次`,
    open: '打开',
  },
  settings: {
    title: '付款设置',
    lead: '各门店的订单在付款失败几次后结束。付款失败指银行卡或二维码被拒，或终端上没有出示任何付款。门店的自助点餐机从下一笔付款起使用新的次数。',
    loadFailed: '无法载入付款设置。',
    columns: { outlet: '门店', limit: '订单结束于' },
    outlet: '门店',
    limit: '订单结束前允许的付款失败次数',
    limitHelp: '1 至 10 次。未设置时，门店使用 3 次。',
    change: '更改门店的次数',
    save: '保存',
    saving: '正在保存',
    saved: '已保存。自助点餐机从下一笔付款起使用。',
    failed: '保存失败，请重试。',
    unknownOutlet: '此门店已不在集团内。',
    tries: (count) => `付款失败 ${String(count)} 次`,
    receipts: {
      column: '收据',
      change: '自助点餐机何时打印收据',
      help: '每张账单在顾客付款时打印收据，并附领取现金回馈的二维码。选择员工要求时，员工重印前不会打印。未设置时，门店每张账单都打印。',
      printing: '打印收据',
      saved: '已保存。自助点餐机从下一张账单起使用。',
      choice: { 'every bill': '每张账单', 'when staff ask': '仅在员工要求时' },
    },
  },
  orders: {
    title: '订单设置',
    lead: '各门店的自助点餐机可以接受哪些订单。更改将在一分钟内生效。',
    loadFailed: '无法载入订单设置。',
    columns: { outlet: '门店', withoutABowl: '不含碗的订单', minimum: '最低碗重', idle: '自助机闲置时间' },
    allowed: '允许',
    notAllowed: '不允许',
    grams: (digits) => `${digits} 克`,
    change: '更改门店的设置',
    changeLead: '选择门店，修改需要的设置，然后保存。',
    outlet: '门店',
    minimum: '最低碗重（克）',
    minimumHint: (least, most) => `低于此重量时，点餐机会请顾客再加一些，绝不收取最低消费。${least} 至 ${most} 克。`,
    minimumRange: (least, most) => `请输入 ${least} 至 ${most} 之间的整数克数。`,
    idleTimes: (askAfter, countdown) => `${askAfter} 秒，然后 ${countdown} 秒`,
    askAfter: '多久后询问是否继续（秒）',
    askAfterHint: (least, most) => `订单在这段时间内没有触碰、扫描或新的重量时，自助机会询问“您还要继续吗？”。范围 ${least} 至 ${most} 秒。`,
    countdown: '订单结束前的倒计时（秒）',
    countdownHint: (least, most) => `询问会倒数这段时间，然后订单结束，不收取任何费用。范围 ${least} 至 ${most} 秒。`,
    secondsRange: (least, most) => `请输入 ${least} 至 ${most} 之间的整数秒数。`,
    allow: '允许不含碗的订单',
    allowHint: '允许时，顾客可以只点饮料或小吃。不允许时，点餐机会请顾客先加一碗。',
    save: '保存',
    saving: '正在保存',
    saved: '已保存，将在一分钟内生效。',
    failed: '保存失败，请重试。',
    unknownOutlet: '此门店已不在集团内。',
    outsideOutlets: '这不是您管理的门店，您无法更改它的设置。',
    othersSaved: (why) => `${why}其他更改已保存。`,
  },
  refunds: {
    title: '退款',
    lead: '记录在刷卡终端或收单机构网站上完成的退款，并对应到所退的账单。金额按账单计算，账单和收据号码保持不变。',
    none: '还没有来自点餐机的账单。',
    loadFailed: '无法载入账单。',
    columns: { receipt: '收据', issued: '付款时间', collected: '实收', refunded: '已退' },
    record: '记录退款',
    recordLead: '选择账单、要退款的项目和原因。',
    bill: '账单',
    billChoice: (receipt, collected) => `${receipt}，${collected}`,
    allRefunded: '这张账单的所有项目都已退款。',
    notRefunded: '不退款',
    wholeBowl: (grams) => `全部 ${grams} 克`,
    alreadyRefunded: (name) => `${name}：已退款`,
    reason: '原因',
    madeAt: '退款方式',
    madeAtChoices: { terminal: '在刷卡终端', 'acquirer site': '在收单机构网站' },
    terminalInvoice: '终端单号',
    terminalInvoiceHint: '按终端退款单据上的号码填写。',
    terminalInvoiceProblem: '请按单据填写单号：只限数字和大写字母。',
    reference: '收单机构网站参考号',
    referenceHint: '字母、数字和横线，按网站显示填写。',
    referenceProblem: '请按显示填写参考号：只限字母、数字和横线。',
    pickALine: '请至少选择一个要退款的项目。',
    goesBack: (money) => `退还 ${money}`,
    save: '记录退款',
    saving: '正在记录',
    saved: '退款已记录。',
    failed: '无法记录退款，请重试。',
    refused: {
      'unknown outlet': '这家门店已不在集团中。',
      'unknown bill': '云端还没有这张账单。',
      'unknown refund reason': '这个原因已不在退款原因列表中，请另选。',
      'nothing collected': '这张账单没有实收金额，无需退款。',
      'unknown line': '所选项目不在这张账单上。',
      'line named twice': '同一项目被选了两次。',
      'line already refunded': '所选项目已经退款。',
      'part of a weighed bowl': '称重的一碗只能整碗退款。',
      'more than the line holds': '所选数量超过该项目剩余的数量。',
      'outside your outlets': '这张账单来自不属于您的门店。',
    },
    history: '这张账单的退款',
    historyColumns: { at: '记录时间', amount: '金额', reason: '原因', madeAt: '方式', by: '记录人' },
    you: '您',
    anotherManager: '其他经理',
  },
  refundReasons: {
    title: '退款原因',
    lead: '经理记录退款时可选择的原因。',
    loadFailed: '无法载入退款原因。',
    legend: '原因',
    hint: (most, chars) => `每行一个原因，最多 ${most} 个，每个最多 ${chars} 个字。`,
    line: (n) => `原因 ${String(n)}`,
    remove: (n) => `删除原因 ${String(n)}`,
    add: '添加原因',
    onlyOwner: '只有老板可以更改这个列表。',
    save: '保存',
    saving: '正在保存',
    saved: '已保存。',
    failed: '无法保存，请重试。',
    needOne: '请至少保留一个原因。',
    namedTwice: (reason) => `“${reason}”在列表中出现了两次。`,
  },
};

const ms: BillAndReceiptStrings = {
  alerts: {
    title: 'Amaran bayaran',
    lead: 'Bayaran kad dan QR di kiosk yang memerlukan tindakan pengurus restoran, yang terbaharu dahulu, seperti yang dimuat naik oleh kiosk.',
    none: 'Tiada bayaran kad atau QR yang memerlukan tindakan pengurus restoran.',
    loadFailed: 'Tidak dapat memuatkan amaran bayaran.',
    columns: { what: 'Amaran', kiosk: 'Kiosk', buzzer: 'Buzzer', amount: 'Amaun', started: 'Bermula', invoice: 'Invois terminal', check: 'Tutup' },
    what: {
      'answer not recorded': 'Jawapan terminal tidak direkodkan: semak slip terminal, satu bil atau pembatalan masih terhutang',
      parked: 'Menunggu jawapan terminal: jika pelanggan menunggu, semak slip terminal',
      'check the terminal': 'Bayaran terhenti: semak slip terminal',
      'charged, no order': 'Dicaj tanpa pesanan: batalkan di terminal, kemudian rekodkan pembatalan',
      'void at the terminal': 'Pembatalan menunggu di terminal',
      'void not done': 'Pembatalan belum selesai: masih terhutang',
      'check the void': 'Jualan yang dibatalkan berbeza: semak slip',
      'order ended': '{kiosk}, buzzer {buzzer}, {amount}: pelanggan tidak dapat membayar selepas {tries} kali cuba. Sila periksa.',
    },
    orderEndedOne: '{kiosk}, buzzer {buzzer}, {amount}: pelanggan tidak dapat membayar selepas 1 kali cuba. Sila periksa.',
    terminalCheck: {
      open: 'Tutup',
      title: 'Tutup bayaran yang tersekat',
      lead: 'Cari jualan itu di terminal kad: slip terminal, sejarah transaksi atau laporan kelompok. Rekodkan apa yang ditunjukkannya. Anda tidak memasukkan amaun: jualan yang dibayar ialah amaun yang diminta oleh kiosk.',
      finding: 'Apa yang ditunjukkan terminal',
      findings: { approved: 'Dibayar', 'not charged': 'Tidak dicaj', 'voided by hand': 'Dibatalkan di terminal' },
      paidBy: 'Dibayar dengan',
      paidByChoices: { card: 'Kad', wallet: 'E-dompet (QR)' },
      invoice: 'Nombor invois',
      invoiceHint: 'INV pada slip terminal.',
      voidInvoiceHint: 'INV pada slip pembatalan terminal: jualan yang dibatalkan.',
      approvalCode: 'Kod kelulusan',
      approvalCodeHint: 'APPR CODE pada slip terminal. Bayaran e-dompet tiada kod.',
      seenOn: 'Dibaca daripada',
      seenOnChoices: { receipt: 'Slip terminal', 'transaction history': 'Sejarah transaksi', 'batch report': 'Laporan kelompok' },
      badInvoice: 'Masukkan nombor invois seperti yang dicetak: digit dan huruf besar, hingga 20.',
      badCode: 'Masukkan kod kelulusan seperti yang dicetak: hingga 8 aksara.',
      submit: 'Tutup bayaran',
      sending: 'Menghantar',
      sent: 'Dihantar ke {kiosk}. Amaran hilang selepas kiosk merekodkannya.',
      failed: 'Tidak dapat menutupnya. Cuba lagi.',
      approvalCodeRequired: 'Masukkan kod kelulusan daripada slip terminal.',
      unknownStation: 'Kiosk ini tiada lagi di cawangan ini.',
      outsideYourOutlets: 'Bayaran ini dibuat di cawangan yang bukan di bawah urusan anda.',
    },
  },
  home: {
    label: 'Bayaran',
    title: {
      'answer not recorded': 'Jawapan tidak direkod',
      parked: 'Menunggu terminal',
      'check the terminal': 'Bayaran terhenti',
      'charged, no order': 'Dicaj tanpa pesanan',
      'void at the terminal': 'Pembatalan menunggu',
      'void not done': 'Pembatalan belum siap',
      'check the void': 'Semak pembatalan',
      'order ended': 'Pelanggan gagal bayar',
    },
    line: (kiosk, buzzer, amount) => `${kiosk} · buzzer\u00a0${String(buzzer)} · ${amount}`,
    tries: (line, tries) => `${line} · ${String(tries)}\u00a0kali\u00a0cuba`,
    open: 'Buka',
  },
  settings: {
    title: 'Tetapan bayaran',
    lead: 'Berapa kali bayaran gagal sebelum pesanan tamat di setiap cawangan. Bayaran gagal ialah kad atau QR yang ditolak, atau tiada apa-apa ditunjukkan di terminal. Kiosk cawangan menggunakan had baharu mulai bayaran seterusnya.',
    loadFailed: 'Tidak dapat memuatkan tetapan bayaran.',
    columns: { outlet: 'Cawangan', limit: 'Pesanan tamat selepas' },
    outlet: 'Cawangan',
    limit: 'Bayaran gagal sebelum pesanan tamat',
    limitHelp: 'Dari 1 hingga 10. Selagi belum ditetapkan, cawangan menggunakan 3.',
    change: 'Tukar had cawangan',
    save: 'Simpan',
    saving: 'Sedang menyimpan',
    saved: 'Disimpan. Kiosk menggunakannya mulai bayaran seterusnya.',
    failed: 'Tidak dapat menyimpan. Cuba lagi.',
    unknownOutlet: 'Cawangan ini tiada lagi dalam kumpulan.',
    tries: (count) => `${String(count)} bayaran gagal`,
    receipts: {
      column: 'Resit',
      change: 'Bila kiosk mencetak resit',
      help: 'Setiap bil mencetak resitnya sebaik pelanggan membayar, dengan QR untuk mengambil pulangan tunai. Jika atas permintaan staf, tiada apa-apa dicetak sehingga staf mencetak semula. Selagi belum ditetapkan, cawangan mencetak setiap bil.',
      printing: 'Cetak resit',
      saved: 'Disimpan. Kiosk menggunakannya mulai bil seterusnya.',
      choice: { 'every bill': 'Untuk setiap bil', 'when staff ask': 'Hanya atas permintaan staf' },
    },
  },
  orders: {
    title: 'Tetapan pesanan',
    lead: 'Apa yang diterima oleh kiosk setiap cawangan dalam satu pesanan. Perubahan berkuat kuasa dalam masa seminit.',
    loadFailed: 'Tidak dapat memuatkan tetapan pesanan.',
    columns: { outlet: 'Cawangan', withoutABowl: 'Pesanan tanpa mangkuk', minimum: 'Mangkuk minimum', idle: 'Masa melahu kiosk' },
    allowed: 'Dibenarkan',
    notAllowed: 'Tidak dibenarkan',
    grams: (digits) => `${digits} g`,
    change: 'Tukar tetapan cawangan',
    changeLead: 'Pilih cawangan, tukar apa yang perlu, kemudian simpan.',
    outlet: 'Cawangan',
    minimum: 'Mangkuk minimum (g)',
    minimumHint: (least, most) => `Di bawah berat ini kiosk meminta pelanggan menambah lagi, dan tidak sekali-kali mengenakan caj minimum. Dari ${least} hingga ${most} g.`,
    minimumRange: (least, most) => `Masukkan nombor bulat gram dari ${least} hingga ${most}.`,
    idleTimes: (askAfter, countdown) => `${askAfter} saat, kemudian ${countdown} saat`,
    askAfter: 'Tanya untuk teruskan selepas (saat)',
    askAfterHint: (least, most) => `Apabila pesanan dibiarkan selama ini tanpa sentuhan, imbasan atau berat baharu, kiosk bertanya "Adakah anda ingin teruskan?". Dari ${least} hingga ${most} saat.`,
    countdown: 'Kiraan detik sebelum pesanan tamat (saat)',
    countdownHint: (least, most) => `Soalan itu mengira detik selama ini, kemudian pesanan tamat tanpa sebarang caj. Dari ${least} hingga ${most} saat.`,
    secondsRange: (least, most) => `Masukkan nombor bulat saat dari ${least} hingga ${most}.`,
    allow: 'Benarkan pesanan tanpa mangkuk',
    allowHint: 'Jika dibenarkan, pelanggan boleh memesan minuman atau snek sahaja. Jika tidak, kiosk meminta satu mangkuk dahulu.',
    save: 'Simpan',
    saving: 'Sedang menyimpan',
    saved: 'Disimpan. Berkuat kuasa di kiosk dalam masa seminit.',
    failed: 'Tidak dapat menyimpan. Cuba lagi.',
    unknownOutlet: 'Cawangan ini tiada lagi dalam kumpulan.',
    outsideOutlets: 'Cawangan ini bukan di bawah anda, jadi anda tidak boleh menukar tetapannya.',
    othersSaved: (why) => `${why} Perubahan anda yang lain telah disimpan.`,
  },
  refunds: {
    title: 'Bayaran balik',
    lead: 'Rekodkan bayaran balik yang dibuat di terminal kad atau di laman pemeroleh, terhadap bil yang dibayar balik. Jumlahnya dikira daripada bil, dan bil serta nombor resitnya kekal.',
    none: 'Belum ada bil daripada kiosk.',
    loadFailed: 'Tidak dapat memuatkan bil.',
    columns: { receipt: 'Resit', issued: 'Dibayar', collected: 'Dikutip', refunded: 'Dibayar balik' },
    record: 'Rekod bayaran balik',
    recordLead: 'Pilih bil, baris yang dibayar balik kepada pelanggan, dan sebabnya.',
    bill: 'Bil',
    billChoice: (receipt, collected) => `${receipt}, ${collected}`,
    allRefunded: 'Setiap baris bil ini telah dibayar balik.',
    notRefunded: 'Tidak dibayar balik',
    wholeBowl: (grams) => `Semua ${grams} g`,
    alreadyRefunded: (name) => `${name}: telah dibayar balik`,
    reason: 'Sebab',
    madeAt: 'Di mana wang dipulangkan',
    madeAtChoices: { terminal: 'Di terminal kad', 'acquirer site': 'Di laman pemeroleh' },
    terminalInvoice: 'Nombor invois terminal',
    terminalInvoiceHint: 'Seperti tercetak pada slip bayaran balik terminal.',
    terminalInvoiceProblem: 'Masukkan nombor invois seperti tercetak: digit dan huruf besar sahaja.',
    reference: 'Rujukan laman pemeroleh',
    referenceHint: 'Huruf, digit dan sengkang, seperti yang ditunjukkan laman itu.',
    referenceProblem: 'Masukkan rujukan seperti yang ditunjukkan: huruf, digit dan sengkang sahaja.',
    pickALine: 'Pilih sekurang-kurangnya satu baris untuk dibayar balik.',
    goesBack: (money) => `${money} dipulangkan`,
    save: 'Rekod bayaran balik',
    saving: 'Sedang merekod',
    saved: 'Bayaran balik direkodkan.',
    failed: 'Tidak dapat merekod bayaran balik. Cuba lagi.',
    refused: {
      'unknown outlet': 'Cawangan ini tiada lagi dalam kumpulan.',
      'unknown bill': 'Awan belum memegang bil ini.',
      'unknown refund reason': 'Sebab ini tiada lagi dalam senarai sebab bayaran balik. Pilih yang lain.',
      'nothing collected': 'Bil ini tidak mengutip apa-apa, jadi tiada yang perlu dibayar balik.',
      'unknown line': 'Baris yang anda pilih tiada pada bil ini.',
      'line named twice': 'Satu baris dipilih dua kali.',
      'line already refunded': 'Baris yang anda pilih telah dibayar balik.',
      'part of a weighed bowl': 'Mangkuk yang ditimbang dibayar balik sepenuhnya atau tidak langsung.',
      'more than the line holds': 'Anda memilih lebih daripada baki baris itu.',
      'outside your outlets': 'Bil ini daripada cawangan yang bukan di bawah anda.',
    },
    history: 'Bayaran balik bil ini',
    historyColumns: { at: 'Direkodkan', amount: 'Jumlah', reason: 'Sebab', madeAt: 'Di mana', by: 'Oleh' },
    you: 'Anda',
    anotherManager: 'Pengurus lain',
  },
  refundReasons: {
    title: 'Sebab bayaran balik',
    lead: 'Sebab yang dipilih pengurus semasa merekod bayaran balik.',
    loadFailed: 'Tidak dapat memuatkan sebab bayaran balik.',
    legend: 'Sebab',
    hint: (most, chars) => `Satu sebab setiap baris, sehingga ${most} sebab, setiap satu sehingga ${chars} aksara.`,
    line: (n) => `Sebab ${String(n)}`,
    remove: (n) => `Buang sebab ${String(n)}`,
    add: 'Tambah sebab',
    onlyOwner: 'Hanya pemilik boleh menukar senarai ini.',
    save: 'Simpan',
    saving: 'Sedang menyimpan',
    saved: 'Disimpan.',
    failed: 'Tidak dapat menyimpan. Cuba lagi.',
    needOne: 'Simpan sekurang-kurangnya satu sebab.',
    namedTwice: (reason) => `"${reason}" ada dua kali dalam senarai.`,
  },
};

export const t: BillAndReceiptStrings = byLocale({ en, zh, ms });
