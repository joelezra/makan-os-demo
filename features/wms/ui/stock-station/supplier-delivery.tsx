import { useCallback, useState } from 'react';
import { NoLongerAuthorised, NumberField, SiteAction, SiteChoices, SiteFrame, SiteHeading, SiteNotice, SiteTextField, SiteTopBar, StationPlace, WhereLine, navigate, rowsOf, gpsReadingOf, useBoundStation, useWhere, type SiteActionState } from '@makan/command-center/kit/stock-station';
import { href } from '@makan/contracts/client';
import { DOCUMENT_KINDS, MOST_STOCK_IN_CHARS, routes } from '../../domain/values.ts';
import { FindStockItem, KeyedLines, LineEditor } from './lines.tsx';
import { PAGE, matching, wms, quantityOf, recordedOf, senOf, stockItemsInUse, useCommandId, useLoaded, wmsAsStation, type KeyedLine, type Recorded } from './shared.ts';
import { s } from './strings.ts';

type DocumentKind = (typeof DOCUMENT_KINDS)[number];

interface DeliveryExtras {
  readonly cost: string;
  readonly lot: string;
  readonly expiry: string;
}

const NO_EXTRAS: DeliveryExtras = { cost: '', lot: '', expiry: '' };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A supplier's delivery, counted at the door of the phone's stock location
 * (wms.md 3.2): the supplier, the document's kind and number as printed, and
 * each stock item taken in with its count and its cost before tax. Recorded
 * as the station (`record supplier delivery`, quantities from `counted`);
 * where the phone was is read for the record and kept on the phone until the
 * cloud takes it.
 */
export default function SupplierDelivery() {
  const station = useBoundStation();
  const where = useWhere();
  const read = useCallback(async () => {
    const [items, suppliers] = await Promise.all([stockItemsInUse(station), wms.show(station.binding.groupId, 'suppliers', { limit: PAGE }, station.as).then(rowsOf)]);
    return { items, suppliers: suppliers.filter((row) => row.endedAt === null).sort((a, b) => a.name.localeCompare(b.name)) };
  }, [station]);
  const { loaded, failure, reload } = useLoaded(read);
  const [supplierTyped, setSupplierTyped] = useState('');
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [documentKind, setDocumentKind] = useState<DocumentKind | null>(null);
  const [documentNumber, setDocumentNumber] = useState('');
  const [itemTyped, setItemTyped] = useState('');
  const [lines, setLines] = useState<readonly KeyedLine[]>([]);
  const [extras, setExtras] = useState<Readonly<Record<string, DeliveryExtras>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const commandId = useCommandId();
  const home = () => {
    navigate(href(routes.stockStation, {}));
  };
  const startAgain = () => {
    setSupplierId(null);
    setSupplierTyped('');
    setDocumentKind(null);
    setDocumentNumber('');
    setLines([]);
    setExtras({});
    setProblem(null);
    setRecorded(null);
  };

  if (recorded?.kind === 'unbound') return <NoLongerAuthorised />;
  const top = <SiteTopBar step={s.delivery.step} title={s.delivery.title} backLabel={s.common.back} onBack={home} />;
  if (loaded === undefined || loaded === null)
    return (
      <SiteFrame title={s.delivery.title} top={top} {...(loaded === null ? { foot: <SiteAction action={{ label: s.common.retry, onClick: reload }} /> } : {})}>
        <SiteNotice tone={loaded === null ? 'problem' : 'note'} text={loaded === null ? (failure ?? s.common.loadFailed) : s.common.loading} />
      </SiteFrame>
    );

  const supplier = loaded.suppliers.find((row) => row.supplierId === supplierId) ?? null;
  if (recorded?.kind === 'done' && supplier !== null)
    return (
      <SiteFrame title={s.delivery.recorded} top={top} foot={<SiteAction action={{ label: s.common.another, onClick: startAgain }} />}>
        <SiteHeading level="page" title={s.delivery.recorded} lead={s.delivery.recordedLead(supplier.name, lines.length)} />
        <WhereLine where={where.now} />
      </SiteFrame>
    );

  const extrasOf = (line: KeyedLine): DeliveryExtras => extras[line.key] ?? NO_EXTRAS;
  const record = async () => {
    setProblem(null);
    if (supplier === null) { setProblem(s.delivery.needsSupplier); return; }
    const number = documentNumber.trim();
    if (documentKind === null || number === '') { setProblem(s.delivery.needsDocument); return; }
    if (lines.length === 0) { setProblem(s.common.needsLines); return; }
    const given = lines.map((line) => ({ line, quantity: quantityOf(line), costSen: senOf(extrasOf(line).cost), lot: extrasOf(line).lot.trim(), expiry: extrasOf(line).expiry.trim() }));
    if (given.some((line) => line.quantity === null)) { setProblem(s.common.needsQuantity); return; }
    if (given.some((line) => line.costSen === null)) { setProblem(s.delivery.needsCost); return; }
    if (given.some((line) => line.line.item.lotTracked && (line.lot === '' || !DAY.test(line.expiry)))) { setProblem(s.delivery.needsLot); return; }
    setSending(true);
    const gpsReading = gpsReadingOf(await where.forRecord());
    const answer = await wmsAsStation.issue(
      station,
      'record supplier delivery',
      {
        stockLocationId: station.binding.stockLocationId,
        gpsReading,
        supplierId: supplier.supplierId,
        documentKind,
        documentNumber: number,
        quantitiesFrom: 'counted',
        lines: given.map(({ line, quantity, costSen, lot, expiry }) => ({
          stockItemId: line.item.stockItemId,
          baseUnits: quantity?.baseUnits ?? 0,
          costSen: costSen ?? 0,
          pack: quantity?.pack ?? null,
          lot: line.item.lotTracked ? lot : null,
          expiry: line.item.lotTracked ? expiry : null,
        })),
      },
      commandId.id(),
    );
    const result = recordedOf(answer);
    commandId.settle(result);
    setSending(false);
    if (result.kind === 'refused' || result.kind === 'failed') setProblem(result.words);
    else setRecorded(result);
    return undefined;
  };
  const action: SiteActionState = sending ? { waiting: s.common.recording } : { label: s.delivery.record, onClick: () => void record() };
  const suppliersFound = supplier === null ? matching(loaded.suppliers, supplierTyped) : [];

  return (
    <SiteFrame title={s.delivery.title} top={top} foot={<SiteAction action={action} />}>
      <StationPlace station={station} />
      <WhereLine where={where.now} />
      <SiteHeading title={s.delivery.supplier} {...(supplier === null ? {} : { aside: supplier.name })} />
      {supplier === null ? (
        <>
          <SiteTextField label={s.delivery.findSupplier} value={supplierTyped} onChange={setSupplierTyped} autoComplete="off" />
          {suppliersFound.length > 0 ? (
            <SiteChoices
              label={s.delivery.supplier}
              tone="ink"
              columns={2}
              choices={suppliersFound.map((row) => ({ id: row.supplierId, label: row.name, state: 'off' }))}
              onPick={(id) => {
                setSupplierId(id);
              }}
            />
          ) : null}
        </>
      ) : (
        <SiteAction
          action={{
            label: s.delivery.findSupplier,
            onClick: () => {
              setSupplierId(null);
            },
          }}
          size="small"
          tone="quiet"
          arrow={false}
        />
      )}
      <SiteHeading title={s.delivery.document} />
      <SiteChoices
        label={s.delivery.document}
        columns={3}
        choices={DOCUMENT_KINDS.map((kind) => ({ id: kind, label: s.delivery.documentKind[kind], state: documentKind === kind ? 'on' : 'off' }))}
        onPick={(id) => {
          setDocumentKind(DOCUMENT_KINDS.find((kind) => kind === id) ?? null);
        }}
      />
      <SiteTextField label={s.delivery.documentNumber} value={documentNumber} onChange={setDocumentNumber} maxLength={MOST_STOCK_IN_CHARS.documentNumber} autoComplete="off" />
      <FindStockItem
        items={loaded.items}
        typed={itemTyped}
        onType={setItemTyped}
        onAdd={(line) => {
          setLines((was) => [...was, line]);
        }}
      />
      <KeyedLines lines={lines}>
        {(line) => (
          <LineEditor
            key={line.key}
            line={line}
            onChange={(changed) => {
              setLines((was) => was.map((held) => (held.key === changed.key ? changed : held)));
            }}
            onRemove={() => {
              setLines((was) => was.filter((held) => held.key !== line.key));
            }}
            more={
              <>
                <NumberField
                  label={s.delivery.cost}
                  unit={station.format.facts.currency.symbol}
                  value={extrasOf(line).cost}
                  onChange={(cost) => {
                    setExtras((was) => ({ ...was, [line.key]: { ...extrasOf(line), cost } }));
                  }}
                />
                {line.item.lotTracked ? (
                  <>
                    <SiteTextField
                      label={s.delivery.lot}
                      value={extrasOf(line).lot}
                      maxLength={MOST_STOCK_IN_CHARS.lot}
                      onChange={(lot) => {
                        setExtras((was) => ({ ...was, [line.key]: { ...extrasOf(line), lot } }));
                      }}
                    />
                    <SiteTextField
                      label={s.delivery.expiry}
                      value={extrasOf(line).expiry}
                      onChange={(expiry) => {
                        setExtras((was) => ({ ...was, [line.key]: { ...extrasOf(line), expiry } }));
                      }}
                    />
                  </>
                ) : null}
              </>
            }
          />
        )}
      </KeyedLines>
      {problem === null ? null : <SiteNotice text={problem} />}
    </SiteFrame>
  );
}
