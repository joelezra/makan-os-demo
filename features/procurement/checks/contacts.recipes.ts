import { recipe } from '@makan/cli/kit';
import { feature as wms } from '../../wms/domain/index.ts';
import { feature } from '../domain/index.ts';

const pf = feature.name;
const EMAIL = 'orders@ahseng.example.com';
const PASS = 'ahsengportalpassdrawnbythebrowser0000000001';
const SECOND_PASS = 'ahsengportalpassdrawnbythebrowser0000000002';
const NO_ORDER = '0192a1b2-0000-7000-8000-00000000dead';

const supplierContacts = recipe("the owner adds a supplier's contact, who is invited by email; the same email twice is refused, and removing the contact ends their portal access at once", {
  journey: 'procurement.supplier-contacts',
  intent:
    "The owner adds Mei Ling at Ah Seng as a portal contact, typed with capitals: the contact is kept under the email in lower case, and an invitation to the portal's sign-in page goes to it (the emulator's outbox). Adding the same address again is refused `already a supplier contact`. The owner reveals her email and number, which records who saw them. Mei Ling signs in; her pass reaches the portal (a confirm of an order Ah Seng does not have is answered `unknown purchase order`). The owner removes her: the contacts list shows her removed, her details can no longer be revealed, and the same pass is turned away at once as `unknown supplier pass`.",
  steps: [
    { line: `${wms.name} add-supplier --code AS01 --name "Ah Seng Meat Supply"`, expect: 'accepted', capture: { supplierId: 'events.0.payload.supplierId' } },
    { line: `${pf} add-supplier-contact --supplier-id {supplierId} --name "Mei Ling" --email Orders@AhSeng.example.com --whatsapp +60123456789`, expect: 'accepted', events: ['supplier contact added'], capture: { contactId: 'events.0.payload.supplierContactId' } },
    { line: `seam outbound-message inbox --key ${EMAIL}`, capture: { invitation: 'link' } },
    { line: `${pf} add-supplier-contact --supplier-id {supplierId} --name "Mei Ling" --email ${EMAIL}`, expect: { refused: 'already a supplier contact' } },
    { line: `${pf} show supplier-contacts --supplier-id {supplierId}`, expect: 'rows', row: { supplierContactId: '{contactId}', removed: false } },
    { line: `${pf} reveal-supplier-contact --supplier-contact-id {contactId}`, expect: 'accepted', events: ['supplier contact revealed'] },
    { line: `${pf} start-supplier-sign-in --email ${EMAIL} --as customer`, expect: 'accepted', events: ['supplier sign-in requested'], capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: `seam outbound-message inbox --key ${EMAIL}`, capture: { token: 'token' } },
    { line: `${pf} sign-in-supplier --challenge-id {challengeId} --token {token} --pass ${PASS} --as customer`, expect: 'accepted', events: ['supplier signed in'] },
    { line: `${pf} confirm-purchase-order --purchase-order-id ${NO_ORDER} --as supplier:${PASS}`, expect: { refused: 'unknown purchase order' } },
    { line: `${pf} remove-supplier-contact --supplier-contact-id {contactId}`, expect: 'accepted', events: ['supplier contact removed'] },
    { line: `${pf} show supplier-contacts --supplier-id {supplierId}`, expect: 'rows', row: { supplierContactId: '{contactId}', removed: true } },
    { line: `${pf} reveal-supplier-contact --supplier-contact-id {contactId}`, expect: { refused: 'unknown supplier contact' } },
    { line: `${pf} confirm-purchase-order --purchase-order-id ${NO_ORDER} --as supplier:${PASS}`, expect: { unauthenticated: 'unknown supplier pass' } },
  ],
});

const supplierSignIn = recipe('a contact signs in with a link sent to their email, good once; an email that is no contact\'s gets the same answer and no link', {
  journey: 'procurement.supplier-sign-in',
  intent:
    "Mei Ling types her email on the portal's sign-in page and a link goes to it; opening it signs her in on that browser. The same link opened again is refused `sign-in link not valid`, as is a wrong token on a fresh link. A second link signs her in on another browser, and the first browser's pass stops. An address that is no contact's is answered alike, and nothing is sent to it. When the group stops using Ah Seng, the remove-ended-supplier-contacts process removes Mei Ling as a contact: her pass is turned away at once.",
  steps: [
    { line: `${wms.name} add-supplier --code AS01 --name "Ah Seng Meat Supply"`, expect: 'accepted', capture: { supplierId: 'events.0.payload.supplierId' } },
    { line: `${pf} add-supplier-contact --supplier-id {supplierId} --name "Mei Ling" --email ${EMAIL}`, expect: 'accepted', events: ['supplier contact added'] },
    { line: `${pf} start-supplier-sign-in --email ${EMAIL} --as customer`, expect: 'accepted', events: ['supplier sign-in requested'], capture: { challengeId: 'events.0.payload.challengeId' } },
    { line: `seam outbound-message inbox --key ${EMAIL}`, capture: { token: 'token' } },
    { line: `${pf} sign-in-supplier --challenge-id {challengeId} --token {token} --pass ${PASS} --as customer`, expect: 'accepted', events: ['supplier signed in'] },
    { line: `${pf} sign-in-supplier --challenge-id {challengeId} --token {token} --pass ${PASS} --as customer`, expect: { refused: 'sign-in link not valid' } },
    { line: `${pf} start-supplier-sign-in --email ${EMAIL} --as customer`, expect: 'accepted', events: ['supplier sign-in requested'], capture: { againId: 'events.0.payload.challengeId' } },
    { line: `${pf} sign-in-supplier --challenge-id {againId} --token wrongtokenwrongtokenwrongtoken00 --pass ${SECOND_PASS} --as customer`, expect: { refused: 'sign-in link not valid' } },
    { line: `seam outbound-message inbox --key ${EMAIL}`, capture: { again: 'token' } },
    { line: `${pf} sign-in-supplier --challenge-id {againId} --token {again} --pass ${SECOND_PASS} --as customer`, expect: 'accepted', events: ['supplier signed in'] },
    { line: `${pf} confirm-purchase-order --purchase-order-id ${NO_ORDER} --as supplier:${SECOND_PASS}`, expect: { refused: 'unknown purchase order' } },
    { line: `${pf} confirm-purchase-order --purchase-order-id ${NO_ORDER} --as supplier:${PASS}`, expect: { unauthenticated: 'unknown supplier pass' } },
    { line: `${pf} start-supplier-sign-in --email nobody@ahseng.example.com --as customer`, expect: 'accepted', events: ['supplier sign-in requested'], capture: { nobodyId: 'events.0.payload.challengeId' } },
    { line: `${pf} sign-in-supplier --challenge-id {nobodyId} --token wrongtokenwrongtokenwrongtoken00 --pass ${SECOND_PASS} --as customer`, expect: { refused: 'sign-in link not valid' } },
    { line: `${pf} sign-in-supplier --challenge-id {challengeId} --token {again} --pass ${PASS} --as customer`, expect: { refused: 'sign-in link not valid' } },
    { line: `${wms.name} end-supplier --supplier-id {supplierId}`, expect: 'accepted' },
    { line: `${pf} confirm-purchase-order --purchase-order-id ${NO_ORDER} --as supplier:${SECOND_PASS}`, expect: { unauthenticated: 'unknown supplier pass' } },
    { line: `${pf} show supplier-contacts --supplier-id {supplierId}`, expect: 'rows', row: { removed: true }, noRow: { removed: false } },
  ],
});

/** The recipes that prove the supplier contact journeys, listed in index.ts. */
export const contactRecipes = [supplierContacts, supplierSignIn];
