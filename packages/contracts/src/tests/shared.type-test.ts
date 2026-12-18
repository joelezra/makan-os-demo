import { BillId, BrandId, CalendarDate, Grams, ItemCode, KdsTicketId, LegalEntityId, MemberId, MenuItemId, Millilitres, Pieces, ReceiptNumber, RecordId, StockItemId, StockLocationId, SupplierId, TokenNumber, type BaseUnit } from '../index.ts';

declare const menuItem: MenuItemId;
declare const stockItem: StockItemId;
declare const grams: Grams;
declare const date: CalendarDate;

export const bill: BillId = BillId.parse('0193b5a2-7c1e-7000-8000-000000000001');
export const member: MemberId = MemberId.parse('0193b5a2-7c1e-7000-8000-000000000002');
export const brand: BrandId = BrandId.parse('0193b5a2-7c1e-7000-8000-000000000003');
export const company: LegalEntityId = LegalEntityId.parse('0193b5a2-7c1e-7000-8000-000000000004');
export const ticket: KdsTicketId = KdsTicketId.parse('0193b5a2-7c1e-7000-8000-000000000005');
export const supplier: SupplierId = SupplierId.parse('0193b5a2-7c1e-7000-8000-000000000006');
export const code: ItemCode = ItemCode.parse('S1');
export const pieces: Pieces = Pieces.parse(3);
export const unit: BaseUnit = 'gram';

// @ts-expect-error a menu item id is not a bill id: a swapped argument fails to compile
export const notBill: BillId = menuItem;
// @ts-expect-error a stock item is not a stock location
export const notLocation: StockLocationId = stockItem;
// @ts-expect-error a contract id is not a bare record id, so a feature names what it points at
export const notRecord: RecordId = menuItem;
// @ts-expect-error grams are not millilitres
export const notMillilitres: Millilitres = grams;
// @ts-expect-error a calendar date is parsed, never a plain string
export const notDate: CalendarDate = '2026-12-11';
export const day: string = date;
// @ts-expect-error a base unit is one of the three
export const notUnit: BaseUnit = 'kilogram';
export const receipt: ReceiptNumber = ReceiptNumber.parse('A2-20261118-0001');
export const buzzer: TokenNumber = TokenNumber.parse(12);
// @ts-expect-error a receipt number is parsed, never a plain string or the bare counter
export const notReceipt: ReceiptNumber = '0001';
// @ts-expect-error a buzzer number is not grams
export const notBuzzer: TokenNumber = grams;
