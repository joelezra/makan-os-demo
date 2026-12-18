import { describe, expect, it } from 'vitest';
import '@makan/contracts/testing/vitest';
import { given } from '@makan/contracts/testing';
import { Email } from '@makan/contracts';
import { feature } from '../index.ts';
import { hashSignInToken, supplierContact, supplierPass, supplierPassIdentityOf, supplierSignIn } from '../contacts.ts';

const groupId = '0192a1b2-0000-7000-8000-000000000001';
const challengeId = '0192a1b2-0000-7000-8000-00000000c001';
const contactId = '0192a1b2-0000-7000-8000-00000000f0a1';
const supplierId = '0192a1b2-0000-7000-8000-00000000b001';
const email = 'orders@ahseng.example.com';
const token = 'linktokenlinktokenlinktoken00001';
const pass = 'ahsengportalpassdrawnbythebrowser0000000001';
const t = (hhmm: string) => `2026-12-13T${hhmm}:00+08:00`;
const customer = (hhmm: string) => ({ actor: { kind: 'customer' }, at: t(hhmm) });
const contact = { record: supplierContact, id: contactId, data: { supplierId, name: 'Mei Ling', email, whatsapp: null } };
const sent = (over: object = {}) => ({
  record: supplierSignIn,
  id: challengeId,
  data: { email, supplierContactId: contactId, requestedAt: t('10:00'), pendingRequest: null, tokenHash: hashSignInToken(challengeId as never, token), sentAt: t('10:00'), usedAt: null, ...over },
});
const signIn = (hhmm: string, records: object[], typed = token) =>
  given(feature, groupId)
    .records(records as never)
    .events([])
    .when({ kind: 'sign in supplier', body: { challengeId, token: typed, pass } }, customer(hhmm));

describe('a supplier contact signs in with a link sent to their email', () => {
  it('keeps an email in lower case and trimmed, so one address is one contact however it was typed', () => {
    expect(Email.parse('  Orders@AhSeng.Example.com ')).toBe(email);
    expect(() => Email.parse('not an address')).toThrow();
  });

  it('opens the portal for 30 days from a link good for 15 minutes, and marks the link used', () => {
    const at = signIn('10:14', [contact, sent()]);
    expect(at).toAccept([{ kind: 'supplier signed in', payload: { supplierContactId: contactId, challengeId } }]);
    expect(at).toWriteRecord(supplierPass, contactId, { ...supplierPassIdentityOf(pass), expiresAt: '2027-01-12T10:14:00.000+08:00' });
    expect(at).toWriteRecord(supplierSignIn, challengeId, { usedAt: t('10:14') });
  });

  it('answers a link that is late, used, unsent, wrong or unknown alike', () => {
    expect(signIn('10:15', [contact, sent()])).toRefuse('sign-in link not valid');
    expect(signIn('10:05', [contact, sent({ usedAt: t('10:02') })])).toRefuse('sign-in link not valid');
    expect(signIn('10:05', [contact, sent({ tokenHash: null, sentAt: null })])).toRefuse('sign-in link not valid');
    expect(signIn('10:05', [contact, sent()], 'wrongtokenwrongtokenwrongtoken00')).toRefuse('sign-in link not valid');
    expect(signIn('10:05', [contact])).toRefuse('sign-in link not valid');
  });

  it('answers every email alike under a new challenge id, and writes a challenge only for a contact with no link on its way or still good', () => {
    const fresh = '00000000-0000-7000-8000-000000000000';
    const answer = [{ kind: 'supplier sign-in requested', payload: { challengeId: fresh } }];
    const ask = (records: object[]) => given(feature, groupId).records(records as never).events([]).when({ kind: 'start supplier sign-in', body: { email } }, customer('10:01'));
    const onItsWay = ask([contact, sent({ pendingRequest: '0192a1b2-0000-7000-8000-00000000c009' })]);
    expect(onItsWay).toAccept(answer);
    expect(onItsWay).not.toWriteRecord(supplierSignIn, fresh, {});
    const noContact = ask([]);
    expect(noContact).toAccept(answer);
    expect(noContact).not.toWriteRecord(supplierSignIn, fresh, {});
    const stillGood = ask([contact, sent()]);
    expect(stillGood).toAccept(answer);
    expect(stillGood).not.toWriteRecord(supplierSignIn, fresh, {});
    expect(stillGood).not.toEraseRecord(supplierSignIn, { id: challengeId });
    const lapsed = given(feature, groupId).records([contact, sent()] as never).events([]).when({ kind: 'start supplier sign-in', body: { email } }, customer('10:15'));
    expect(lapsed).toEraseRecord(supplierSignIn, { id: challengeId });
    const again = ask([contact, sent({ usedAt: t('10:00') })]);
    expect(again).toAccept(answer);
    expect(again).toEraseRecord(supplierSignIn, { id: challengeId });
    expect(again).toWriteRecord(supplierSignIn, fresh, { email, supplierContactId: contactId, pendingRequest: fresh, tokenHash: null });
  });
});
