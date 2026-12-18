import { useCallback, useState } from 'react';
import { NoLongerAuthorised, NumberField, SiteAction, SiteChoices, SiteFrame, SiteHeading, SiteNotice, SiteTopBar, StationPlace, WhereLine, navigate, rowsOf, gpsReadingOf, useBoundStation, useWhere, type SiteActionState } from '@makan/command-center/kit/stock-station';
import { href } from '@makan/contracts/client';
import { routes } from '../../domain/values.ts';
import { PAGE, recordedOf, useCommandId, useLoaded, wholeOf, wms, wmsAsStation, type Recorded } from './shared.ts';
import { s } from './strings.ts';

/**
 * A transfer arriving at the phone's stock location (wms.md 4.2): the
 * transfers on the way here, and for the one picked, what was received on
 * each line, in base units, starting from what was sent so a full arrival is
 * one press. Zero is a line that never came; a difference stays on the
 * transfer for the managers to resolve on the command centre. Recorded as the
 * station (`receive transfer`).
 */
export default function ReceiveTransfer() {
  const station = useBoundStation();
  const where = useWhere();
  const here = station.binding.stockLocationId;
  const read = useCallback(async () => {
    const [transfers, items, locations] = await Promise.all([
      wms.show(station.binding.groupId, 'transfers', { toStockLocationId: here, limit: PAGE }, station.as).then(rowsOf),
      wms.show(station.binding.groupId, 'stock-items', { limit: PAGE }, station.as).then(rowsOf),
      wms.show(station.binding.groupId, 'stock-locations', { limit: PAGE }, station.as).then(rowsOf),
    ]);
    return {
      onTheWay: transfers.filter((row) => row.state === 'in transit').sort((a, b) => a.sentDay.localeCompare(b.sentDay)),
      itemName: new Map<string, string>(items.map((row) => [row.stockItemId, row.name])),
      placeName: new Map<string, string>(locations.map((row) => [row.stockLocationId, row.name])),
    };
  }, [station, here]);
  const { loaded, failure, reload } = useLoaded(read);
  const [transferId, setTransferId] = useState<string | null>(null);
  const [received, setReceived] = useState<Readonly<Record<number, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const commandId = useCommandId();
  const home = () => {
    navigate(href(routes.stockStation, {}));
  };
  const startAgain = () => {
    setTransferId(null);
    setReceived({});
    setProblem(null);
    setRecorded(null);
    reload();
  };

  if (recorded?.kind === 'unbound') return <NoLongerAuthorised />;
  const top = <SiteTopBar step={s.receive.step} title={s.receive.title} backLabel={s.common.back} onBack={home} />;
  if (loaded === undefined || loaded === null)
    return (
      <SiteFrame title={s.receive.title} top={top} {...(loaded === null ? { foot: <SiteAction action={{ label: s.common.retry, onClick: reload }} /> } : {})}>
        <SiteNotice tone={loaded === null ? 'problem' : 'note'} text={loaded === null ? (failure ?? s.common.loadFailed) : s.common.loading} />
      </SiteFrame>
    );

  const transfer = loaded.onTheWay.find((row) => row.transferId === transferId) ?? null;
  const fromName = (stockLocationId: string) => loaded.placeName.get(stockLocationId) ?? stockLocationId;
  if (recorded?.kind === 'done' && transfer !== null)
    return (
      <SiteFrame title={s.receive.recorded} top={top} foot={<SiteAction action={{ label: s.common.another, onClick: startAgain }} />}>
        <SiteHeading level="page" title={s.receive.recorded} lead={s.receive.recordedLead(fromName(transfer.fromStockLocationId))} />
        <WhereLine where={where.now} />
      </SiteFrame>
    );

  const typedOf = (lineNumber: number, sent: number) => received[lineNumber] ?? String(sent);
  const receive = async () => {
    setProblem(null);
    if (transfer === null) { setProblem(s.receive.pick); return; }
    const counts = transfer.lines.map((line) => ({ lineNumber: line.lineNumber, baseUnits: wholeOf(typedOf(line.lineNumber, line.baseUnitsSent)) }));
    if (counts.some((line) => line.baseUnits === null)) { setProblem(s.common.needsQuantity); return; }
    setSending(true);
    const gpsReading = gpsReadingOf(await where.forRecord());
    const answer = await wmsAsStation.issue(
      station,
      'receive transfer',
      { stockLocationId: here, gpsReading, transferId: transfer.transferId, lines: counts.map(({ lineNumber, baseUnits }) => ({ lineNumber, baseUnits: baseUnits ?? 0, pack: null })) },
      commandId.id(),
    );
    const result = recordedOf(answer);
    commandId.settle(result);
    setSending(false);
    if (result.kind === 'refused' || result.kind === 'failed') setProblem(result.words);
    else setRecorded(result);
    return undefined;
  };
  const action: SiteActionState = transfer === null ? { blocked: s.receive.pick } : sending ? { waiting: s.common.recording } : { label: s.receive.record, onClick: () => void receive() };

  return (
    <SiteFrame title={s.receive.title} top={top} foot={<SiteAction action={action} />}>
      <StationPlace station={station} />
      <WhereLine where={where.now} />
      <SiteHeading title={s.receive.pick} />
      {loaded.onTheWay.length === 0 ? (
        <SiteNotice tone="note" text={s.receive.none} />
      ) : (
        <SiteChoices
          label={s.receive.pick}
          tone="ink"
          choices={loaded.onTheWay.map((row) => ({ id: row.transferId, label: s.receive.from(fromName(row.fromStockLocationId), station.format.dateShort(row.sentDay)), state: row.transferId === transferId ? 'on' : 'off' }))}
          onPick={(id) => {
            setTransferId(id);
            setReceived({});
          }}
        />
      )}
      {transfer === null
        ? null
        : transfer.lines.map((line) => {
            const unit = s.common.baseUnit[line.baseUnit];
            return (
              <NumberField
                key={line.lineNumber}
                label={`${loaded.itemName.get(line.stockItemId) ?? line.stockItemId}: ${s.receive.sent(`${station.format.count(line.baseUnitsSent)} ${unit}`)}`}
                unit={unit}
                value={typedOf(line.lineNumber, line.baseUnitsSent)}
                onChange={(typed) => {
                  setReceived((was) => ({ ...was, [line.lineNumber]: typed }));
                }}
              />
            );
          })}
      {problem === null ? null : <SiteNotice text={problem} />}
    </SiteFrame>
  );
}
