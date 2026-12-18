import type { MarketFormat, SheetCell } from '@makan/command-center/kit';
import { phoneMasked } from '../domain/values.ts';
import type { CrmRow } from './reads.ts';
import { t } from './given-vouchers.strings.ts';

/** What a voucher given is: a member's voucher, or a printed cash voucher card. */
export type GivenType = 'member voucher' | 'cash voucher card';

/** Where a voucher given stands, in the words the list filters by, the same for a member voucher and a cash voucher card. */
export type GivenStatus = 'usable' | 'held' | 'used' | 'cancelled' | 'expired';

export const GIVEN_TYPES: readonly GivenType[] = ['member voucher', 'cash voucher card'];
export const GIVEN_STATUSES: readonly GivenStatus[] = ['usable', 'held', 'used', 'cancelled', 'expired'];

/** One step of a voucher's life as its history shows it: a member voucher's or a card's steps, with a card's printing and voiding from its print run. */
export type GivenStep = CrmRow<'voucher-history'>['steps'][number] | CrmRow<'card-history'>['steps'][number] | { readonly kind: 'printed'; readonly at: string } | { readonly kind: 'voided'; readonly at: string };

interface GivenMember {
  readonly memberNumber: number | null;
  readonly phone: string | null;
}

/** One row of the given vouchers list. A cash voucher card's reference is its printed serial, never its code. */
export interface GivenRow {
  readonly key: string;
  readonly type: GivenType;
  readonly reference: string;
  readonly memberId: string | null;
  readonly member: GivenMember | null;
  readonly campaign: string;
  readonly how: string;
  readonly givenAt: string;
  /** The market date it was given on, which the date filter reads. */
  readonly givenOn: string;
  /** The last market date it can be used on; null when it has no end. */
  readonly validUntil: string | null;
  readonly status: GivenStatus;
  readonly used: { readonly outletId: string; readonly at: string } | null;
  readonly receipt: string | null;
  readonly steps: readonly GivenStep[];
}

/** The reads the list is made of, each read whole. */
export interface GivenReads {
  readonly vouchers: readonly CrmRow<'vouchers'>[];
  readonly histories: readonly CrmRow<'voucher-history'>[];
  readonly members: readonly CrmRow<'members'>[];
  readonly runs: readonly CrmRow<'print-runs'>[];
  readonly cards: readonly CrmRow<'card-history'>[];
  readonly campaigns: readonly CrmRow<'campaigns'>[];
}

const printedSerialOf = (run: { readonly prefix: string; readonly digits: number }, serial: number): string => `${run.prefix}${String(serial).padStart(run.digits, '0')}`;

const byTime = (a: GivenStep, b: GivenStep) => a.at.localeCompare(b.at);

const memberStatus = (row: CrmRow<'vouchers'>, steps: readonly GivenStep[]): GivenStatus => {
  if (row.status === 'redeemed') return 'used';
  if (row.status === 'revoked') return 'cancelled';
  if (row.status === 'lapsed') return 'expired';
  return steps.at(-1)?.kind === 'held' ? 'held' : 'usable';
};

const lastUse = (steps: readonly GivenStep[]) => steps.findLast((step) => step.kind === 'redeemed');

/** Every voucher given, newest first: each member voucher, and each cash voucher card of every cash voucher print run. */
export function givenRowsOf(reads: GivenReads, format: MarketFormat, today = format.today()): readonly GivenRow[] {
  const histories = new Map(reads.histories.map((row) => [row.voucherId, row.steps]));
  const members = new Map(
    reads.members.map((row) => [
      row.memberId,
      {
        memberNumber: row.memberNumber,
        phone: row.erasedAt !== null || row.identity?.phone == null ? null : phoneMasked(row.identity.phone),
      },
    ]),
  );
  const campaigns = new Map(reads.campaigns.map((row) => [row.campaignId, row.campaign.name]));
  const cards = new Map(reads.cards.map((row) => [`${row.printRunId}:${String(row.serial)}`, row.steps]));
  const memberRows = reads.vouchers.map((row): GivenRow => {
    const steps = [...(histories.get(row.voucherId) ?? [{ kind: 'issued' as const, at: row.issuedAt }])].sort(byTime);
    const use = lastUse(steps);
    return {
      key: row.voucherId,
      type: 'member voucher',
      reference: row.reference,
      memberId: row.memberId,
      member: members.get(row.memberId) ?? null,
      campaign: row.campaignName,
      how: t.how[row.why.kind],
      givenAt: row.issuedAt,
      givenOn: format.today(new Date(row.issuedAt)),
      validUntil: row.expiresAt === null ? null : format.today(new Date(row.expiresAt)),
      status: memberStatus(row, steps),
      used: use?.kind === 'redeemed' ? { outletId: use.outletId, at: use.at } : row.redeemed === null ? null : { outletId: row.redeemed.outletId, at: row.redeemed.at },
      receipt: use?.kind === 'redeemed' ? use.receiptNumber : null,
      steps,
    };
  });
  const cardRows = reads.runs
    .filter((run) => run.kind === 'cash voucher card')
    .flatMap((run) =>
      run.cashCards.map((card): GivenRow => {
        const steps = [{ kind: 'printed' as const, at: run.madeAt }, ...(cards.get(`${run.printRunId}:${String(card.serial)}`) ?? []), ...(card.voidedAt === null ? [] : [{ kind: 'voided' as const, at: card.voidedAt }])].sort(byTime);
        const use = lastUse(steps);
        const status: GivenStatus = card.voidedAt !== null ? 'cancelled' : use !== undefined ? 'used' : run.heldSerials.includes(card.serial) ? 'held' : run.lastDay !== null && run.lastDay < today ? 'expired' : 'usable';
        return {
          key: `${run.printRunId}:${String(card.serial)}`,
          type: 'cash voucher card',
          reference: printedSerialOf(run, card.serial),
          memberId: null,
          member: null,
          campaign: campaigns.get(run.campaignId) ?? '',
          how: t.how.printed,
          givenAt: run.madeAt,
          givenOn: format.today(new Date(run.madeAt)),
          validUntil: run.lastDay,
          status,
          used: use?.kind === 'redeemed' ? { outletId: use.outletId, at: use.at } : null,
          receipt: use?.kind === 'redeemed' ? use.receiptNumber : null,
          steps,
        };
      }),
    );
  return [...memberRows, ...cardRows].sort((a, b) => b.givenAt.localeCompare(a.givenAt) || a.reference.localeCompare(b.reference));
}

/** What narrows the list: the words searched, the member a typed phone found, the type, the status and the dates given. */
export interface GivenFilters {
  readonly words: string;
  readonly phoneMemberId: string | null;
  readonly type: GivenType | 'all';
  readonly status: GivenStatus | 'all';
  readonly from: string;
  readonly until: string;
}

export const NO_GIVEN_FILTERS: GivenFilters = {
  words: '',
  phoneMemberId: null,
  type: 'all',
  status: 'all',
  from: '',
  until: '',
};

/** Whether a row passes the filters: the search matches its reference, its member number or the member a typed phone found. */
export function givenMatches(row: GivenRow, by: GivenFilters): boolean {
  if (by.type !== 'all' && row.type !== by.type) return false;
  if (by.status !== 'all' && row.status !== by.status) return false;
  if (by.from !== '' && row.givenOn < by.from) return false;
  if (by.until !== '' && row.givenOn > by.until) return false;
  const words = by.words.trim().toUpperCase();
  if (words === '') return true;
  if (by.phoneMemberId !== null) return row.memberId === by.phoneMemberId;
  const number = row.member?.memberNumber;
  return row.reference.toUpperCase().includes(words) || (number != null && String(number) === words.replace(/^#/, ''));
}

/** The export's file as rows, a header first: what the list shows of each voucher, the masked phone only. */
export function givenSheetOf(rows: readonly GivenRow[], format: MarketFormat, outletName: (outletId: string) => string): readonly (readonly SheetCell[])[] {
  const c = t.columns;
  return [
    [c.type, c.reference, c.memberNumber, c.phone, c.campaign, c.how, c.given, c.validUntil, c.status, c.usedAt, c.usedOn, c.receipt],
    ...rows.map((row) => [
      t.types[row.type],
      row.reference,
      row.member?.memberNumber ?? null,
      row.member?.phone ?? null,
      row.campaign,
      row.how,
      format.today(new Date(row.givenAt)),
      row.validUntil,
      t.statuses[row.status],
      row.used === null ? null : outletName(row.used.outletId),
      row.used === null ? null : format.today(new Date(row.used.at)),
      row.receipt,
    ]),
  ];
}
