import { defineChecks, kindsOf } from '@makan/cli/kit';
import { feature } from '../domain/index.ts';

const nowhere = '0192a1b2-0000-7000-8000-00000000dead';
const customer = { kind: 'customer' } as const;

/** They run on any target and change nothing: a supplier the group does not have is refused, and so is removing or revealing a contact it does not have, and WhatsApp on a message that asks nothing of the supplier; an email that is no contact's gets the same answer and nothing sent, a link the group never sent opens nothing, and the contacts list shows. */
export const contactChecks = defineChecks(feature, (check) => [
  check("a contact for a supplier the group does not have, or a contact it does not have removed or revealed, is refused; an unknown email asks for a link and is answered alike, with nothing sent; an unknown link opens nothing", { writes: true }, async (t) => {
    t.expect(await t.run('add supplier contact', { supplierId: nowhere, name: 'Mei Ling', email: 'orders@supplier.example.com', whatsapp: null })).toBeRefused('unknown supplier');
    t.expect(await t.run('remove supplier contact', { supplierContactId: nowhere })).toBeRefused('unknown supplier contact');
    t.expect(await t.run('reveal supplier contact', { supplierContactId: nowhere })).toBeRefused('unknown supplier contact');
    const asked = await t.run('start supplier sign-in', { email: 'nobody@supplier.example.com' }, customer);
    t.expect(asked.outcome).toBe('accepted');
    t.expect(kindsOf(asked)).toEqual(['supplier sign-in requested']);
    t.expect(await t.run('sign in supplier', { challengeId: nowhere, token: 'A'.repeat(32), pass: 'B'.repeat(43) }, customer)).toBeRefused('sign-in link not valid');
    t.expect(Array.isArray(await t.show('supplier-contacts', {}))).toBe(true);
  }),
  check('the invitation, sign-in link and order message senders answer to their seam, which is left delivering', { writes: true }, async (t) => {
    await t.drill('invite-supplier-contact', 'delivered');
    await t.drill('send-supplier-sign-in', 'delivered');
    await t.drill('send-supplier-notice', 'delivered');
  }),
  check('WhatsApp on a message that asks the supplier to do nothing is turned away, so no setting changes', { writes: true }, async (t) => {
    const settings = { 'new order': { email: true, whatsapp: true }, 'order changed': { email: true, whatsapp: true }, 'change answered': { email: true, whatsapp: true }, reminder: { email: false, whatsapp: true }, 'invoice disputed': { email: true, whatsapp: true }, 'invoice signed off': { email: true } };
    t.expect((await t.run('set supplier notice settings', settings)).outcome).toBe('invalid');
  }),
]);
