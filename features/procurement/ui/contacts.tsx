import { useMemo, useState } from 'react';
import { Button, Chip, DetailFacts, DetailSection, DetailSheet, Form, Loading, Notice, RecordTable, Row, Screen, Section, SelectField, SheetBody, Text, TextField, ToSignIn, Toast, Unanswered, fieldProblem, issuer, marketFormat, newCommandId, reader, sayFailure, sayNoAnswer, toSignIn, useShown, useStaffSession, type MarketFormat, type PageProps, type Problem, type ShownRow, type SignedIn } from '@makan/command-center/kit';
import { marketOf } from '@makan/contracts/client';
import type { feature as organisationFeature } from '../../organisation/domain/index.ts';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import type { feature as wmsFeature } from '../../wms/domain/index.ts';
import { WMS_SET_UP } from '../../wms/domain/values.ts';
import type { feature } from '../domain/index.ts';
import { EMAIL_SHAPE, type routes } from '../domain/values.ts';
import { t } from './strings.ts';

const reads = reader<typeof feature>('procurement');
const sends = issuer<typeof feature>('procurement');
const wms = reader<typeof wmsFeature>(WMS_SET_UP.feature);
const organisation = reader<typeof organisationFeature>(ORGANISATION.feature);

type ContactRow = ShownRow<typeof feature, 'supplier-contacts'>;
type SupplierRow = ShownRow<typeof wmsFeature, typeof WMS_SET_UP.suppliers>;

const LIST = { limit: 500 } as const;
const REREADS = ['supplier-contacts', 'supplier-contact-counts'] as const;
const MOBILE_SHAPE = /^\+[1-9]\d{7,14}$/;

interface Reach {
  readonly email: string | null;
  readonly whatsapp: string | null;
}

/** `/purchasing/contacts` (routes.supplierContacts): the people at each supplier who sign in to the supplier portal (procurement.md 7) by name, current ones first, each opened to show its email and number or remove it, and a new one added with an invitation by email. */
export default function SupplierContactsPage({ groupId }: PageProps<typeof routes.supplierContacts>) {
  const words = t.contacts;
  const session = useStaffSession();
  const staff = session.state === 'signed in' ? session.staff : null;
  const contacts = useShown(reads, groupId, 'supplier-contacts', LIST);
  const supplierRows = useShown(wms, groupId, WMS_SET_UP.suppliers, LIST);
  const market = useShown(organisation, groupId, ORGANISATION.market);
  const format = marketFormat(marketOf(market.rows[0]?.market));
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState<{ readonly at: number; readonly text: string } | null>(null);

  const supplierNames = useMemo(() => new Map<string, string>(supplierRows.rows.map((row) => [row.supplierId, row.name])), [supplierRows.rows]);
  const currentFirst = useMemo(() => [...contacts.rows.filter((row) => !row.removed), ...contacts.rows.filter((row) => row.removed)], [contacts.rows]);
  const opened = open === null ? null : (contacts.rows.find((row) => row.supplierContactId === open) ?? null);
  const supplierOf = (row: ContactRow) => supplierNames.get(row.supplierId) ?? '';
  const whoOf = (row: ContactRow) => row.identity?.name ?? supplierOf(row);

  const done = (text: string) => {
    setOpen(null);
    setAdding(false);
    setSaid({ at: Date.now(), text });
  };

  if (contacts.state === 'signed out') return <Screen kind="office" title={words.title} staff={{ groupId, who: staff }}><ToSignIn /></Screen>;

  return (
    <Screen
      kind="office"
      wide
      title={words.title}
      lead={words.lead}
      staff={{ groupId, who: staff }}
      actions={
        sends.canIssue(staff, 'add supplier contact') ? (
          <Button
            icon="plus"
            onClick={() => {
              setOpen(null);
              setAdding(true);
            }}
          >
            {words.add}
          </Button>
        ) : undefined
      }
    >
      {contacts.state === 'reading' && contacts.rows.length === 0 && <Loading label={t.loading} />}
      {contacts.state === 'failed' && <Notice tone="error" action={<Button variant="secondary" onClick={contacts.reread}>{t.retry}</Button>}>{words.loadFailed}</Notice>}
      {contacts.state === 'rows' && contacts.rows.length === 0 && (
        <Section>
          <Text tone="muted">{words.empty}</Text>
        </Section>
      )}
      {contacts.rows.length > 0 && (
        <RecordTable
          rows={currentFirst}
          keyOf={(row) => row.supplierContactId}
          selected={opened?.supplierContactId ?? null}
          open={{
            label: (row) => words.open(whoOf(row)),
            onOpen: (row) => {
              setAdding(false);
              setOpen(row.supplierContactId);
            },
          }}
          columns={[
            { label: words.columns.name, cell: (row) => row.identity?.name ?? words.erased, wrap: true },
            { label: words.columns.supplier, cell: supplierOf, wrap: true },
            { label: words.columns.added, cell: (row) => format.dateTime(row.addedAt) },
            { label: words.columns.lastSignedIn, cell: (row) => (row.lastSignedInAt === null ? words.never : format.dateTime(row.lastSignedInAt)) },
            { label: words.columns.state, cell: (row) => (row.removed ? <Chip tone="muted">{words.removedState}</Chip> : <Chip tone="ok">{words.active}</Chip>) },
          ]}
        />
      )}
      <Text tone="muted">{words.privacy}</Text>
      <DetailSheet
        open={adding || opened !== null}
        onClose={() => {
          setOpen(null);
          setAdding(false);
        }}
        title={adding ? words.addTitle : opened === null ? '' : whoOf(opened)}
      >
        {adding && (
          <SheetBody>
            <AddForm groupId={groupId} suppliers={supplierRows.rows.filter((row) => row.endedAt === null)} onDone={done} />
          </SheetBody>
        )}
        {opened !== null && <ContactSheet key={opened.supplierContactId} groupId={groupId} staff={staff} format={format} contact={opened} supplier={supplierOf(opened)} onDone={done} />}
      </DetailSheet>
      {said !== null && <Toast key={said.at} text={said.text} />}
    </Screen>
  );
}

async function issued(answer: ReturnType<typeof sends.issue>): Promise<string | null> {
  const answered = await answer;
  if (answered instanceof Unanswered) return sayNoAnswer(answered);
  if (answered.outcome === 'accepted') return null;
  if (answered.outcome === 'unauthenticated') {
    toSignIn();
    return t.staff.failed;
  }
  if (answered.outcome === 'refused') return t.contacts.refused[answered.refusal] ?? sayFailure(answered);
  return sayFailure(answered);
}

function ContactSheet({ groupId, staff, format, contact, supplier, onDone }: { readonly groupId: string; readonly staff: SignedIn | null; readonly format: MarketFormat; readonly contact: ContactRow; readonly supplier: string; readonly onDone: (text: string) => void }) {
  const words = t.contacts;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [reach, setReach] = useState<Reach | 'showing' | 'failed' | null>(null);

  const show = async () => {
    setReach('showing');
    const answered = await sends.issue(groupId, 'reveal supplier contact', { supplierContactId: contact.supplierContactId }, newCommandId());
    if (answered instanceof Unanswered || answered.outcome !== 'accepted') {
      if (!(answered instanceof Unanswered) && answered.outcome === 'unauthenticated') toSignIn();
      setReach('failed');
      return;
    }
    const [shown] = (answered.revealed ?? []) as readonly Partial<Reach>[];
    setReach({ email: shown?.email ?? null, whatsapp: shown?.whatsapp ?? null });
  };

  const remove = async () => {
    setBusy(true);
    setFailure(undefined);
    const problem = await issued(sends.issue(groupId, 'remove supplier contact', { supplierContactId: contact.supplierContactId }, newCommandId(), { rereads: REREADS }));
    setBusy(false);
    if (problem === null) onDone(words.removed);
    else setFailure(problem);
  };

  return (
    <>
      <DetailSection title={words.details}>
        <DetailFacts
          items={[
            { label: words.columns.name, value: contact.identity?.name ?? words.erased },
            { label: words.columns.supplier, value: supplier },
            { label: words.columns.added, value: format.dateTime(contact.addedAt) },
            { label: words.columns.lastSignedIn, value: contact.lastSignedInAt === null ? words.never : format.dateTime(contact.lastSignedInAt) },
            { label: words.columns.state, value: contact.removed ? words.removedState : words.active },
          ]}
        />
      </DetailSection>
      {!contact.removed && sends.canIssue(staff, 'reveal supplier contact') && (
        <DetailSection title={words.reach}>
          {typeof reach === 'object' && reach !== null ? (
            <>
              <DetailFacts
                items={[
                  { label: words.email, value: reach.email ?? words.erased },
                  { label: words.whatsappShown, value: reach.whatsapp ?? words.noWhatsapp },
                ]}
              />
              <Button
                variant="secondary"
                onClick={() => {
                  setReach(null);
                }}
              >
                {words.hide}
              </Button>
            </>
          ) : (
            <Button variant="secondary" busy={reach === 'showing'} busyLabel={words.showing} onClick={() => void show()}>
              {words.show}
            </Button>
          )}
          {reach === 'failed' && <Notice tone="error">{words.showFailed}</Notice>}
        </DetailSection>
      )}
      {!contact.removed && sends.canIssue(staff, 'remove supplier contact') && (
        <DetailSection title={words.remove}>
          {!asking && (
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(true);
              }}
            >
              {words.remove}
            </Button>
          )}
          {asking && (
            <>
              <Text>{words.removeLead}</Text>
              <Row>
                <Button variant="danger" busy={busy} busyLabel={words.removing} onClick={() => void remove()}>
                  {words.removeSure}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setAsking(false);
                  }}
                >
                  {words.keep}
                </Button>
              </Row>
            </>
          )}
          {failure !== undefined && <Notice tone="error">{failure}</Notice>}
        </DetailSection>
      )}
    </>
  );
}

function mobileOf(typed: string): string {
  const digits = typed.replace(/[\s()-]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('60')) return `+${digits}`;
  return digits.startsWith('0') ? `+60${digits.slice(1)}` : digits;
}

function AddForm({ groupId, suppliers, onDone }: { readonly groupId: string; readonly suppliers: readonly SupplierRow[]; readonly onDone: (text: string) => void }) {
  const words = t.contacts;
  const [supplierId, setSupplierId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [problems, setProblems] = useState<Readonly<Record<string, Problem>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();

  const submit = async () => {
    const found: Record<string, Problem> = {};
    const typedEmail = email.trim();
    const mobile = whatsapp.trim() === '' ? null : mobileOf(whatsapp.trim());
    if (supplierId === '') found['supplier'] = fieldProblem(words.pick.supplier);
    if (name.trim() === '') found['name'] = fieldProblem(words.pick.name);
    if (!EMAIL_SHAPE.test(typedEmail)) found['email'] = fieldProblem(words.pick.email);
    if (mobile !== null && !MOBILE_SHAPE.test(mobile)) found['whatsapp'] = fieldProblem(words.pick.whatsapp);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setFailure(undefined);
    const problem = await issued(sends.issue(groupId, 'add supplier contact', { supplierId, name: name.trim(), email: typedEmail, whatsapp: mobile }, newCommandId(), { rereads: REREADS }));
    setBusy(false);
    if (problem === null) onDone(words.added);
    else setFailure(problem);
  };

  return (
    <Form onSubmit={() => void submit()} submit={words.add} busy={busy} busyLabel={words.adding} failure={failure}>
      <Text tone="muted">{words.addLead}</Text>
      <SelectField
        label={words.supplier}
        value={supplierId}
        error={problems['supplier']}
        onChange={(event) => {
          setSupplierId(event.currentTarget.value);
        }}
      >
        <option value="">{words.choose}</option>
        {suppliers.map((row) => (
          <option key={row.supplierId} value={row.supplierId}>
            {row.name}
          </option>
        ))}
      </SelectField>
      <TextField
        label={words.name}
        autoComplete="off"
        value={name}
        error={problems['name']}
        onChange={(event) => {
          setName(event.currentTarget.value);
        }}
      />
      <TextField
        label={words.email}
        type="email"
        autoComplete="off"
        value={email}
        error={problems['email']}
        onChange={(event) => {
          setEmail(event.currentTarget.value);
        }}
      />
      <TextField
        label={words.whatsapp}
        hint={words.whatsappHint}
        type="tel"
        inputMode="tel"
        width="short"
        value={whatsapp}
        error={problems['whatsapp']}
        onChange={(event) => {
          setWhatsapp(event.currentTarget.value);
        }}
      />
    </Form>
  );
}
