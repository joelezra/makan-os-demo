import { useCallback, useState } from 'react';
import { NoLongerAuthorised, SiteAction, SiteChoices, SiteFrame, SiteHeading, SiteNotice, SiteTopBar, StationPlace, WhereLine, navigate, rowsOf, gpsReadingOf, useBoundStation, useWhere, type SiteActionState } from '@makan/command-center/kit/stock-station';
import { href } from '@makan/contracts/client';
import { routes } from '../../domain/values.ts';
import { FindStockItem, KeyedLines, LineEditor } from './lines.tsx';
import { PAGE, quantityOf, recordedOf, stockItemsInUse, useCommandId, useLoaded, wms, wmsAsStation, type KeyedLine, type Recorded } from './shared.ts';
import { s } from './strings.ts';

/**
 * A transfer leaving the phone's stock location (wms.md 3.6): where it goes
 * and each stock item sent, counted as it is packed. Only stock items on hand
 * here can be found, each with what is on hand beside it; sending more than
 * that is the cloud's refusal to give. Recorded as the station (`send
 * transfer`), answering no outlet order: picking an order stays on the
 * command centre's page this week.
 */
export default function SendTransfer() {
  const station = useBoundStation();
  const where = useWhere();
  const here = station.binding.stockLocationId;
  const read = useCallback(async () => {
    const [items, locations, onHand] = await Promise.all([
      stockItemsInUse(station),
      wms.show(station.binding.groupId, 'stock-locations', { limit: PAGE }, station.as).then(rowsOf),
      wms.show(station.binding.groupId, 'stock-on-hand', { stockLocationId: here, limit: PAGE }, station.as).then(rowsOf),
    ]);
    const held = onHand[0]?.items ?? {};
    return {
      items: items.filter((item) => (held[item.stockItemId]?.baseUnits ?? 0) > 0),
      held,
      places: locations.filter((row) => row.endedAt === null && row.stockLocationId !== here).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [station, here]);
  const { loaded, failure, reload } = useLoaded(read);
  const [toId, setToId] = useState<string | null>(null);
  const [itemTyped, setItemTyped] = useState('');
  const [lines, setLines] = useState<readonly KeyedLine[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const commandId = useCommandId();
  const home = () => {
    navigate(href(routes.stockStation, {}));
  };
  const startAgain = () => {
    setToId(null);
    setLines([]);
    setProblem(null);
    setRecorded(null);
    reload();
  };

  if (recorded?.kind === 'unbound') return <NoLongerAuthorised />;
  const top = <SiteTopBar step={s.send.step} title={s.send.title} backLabel={s.common.back} onBack={home} />;
  if (loaded === undefined || loaded === null)
    return (
      <SiteFrame title={s.send.title} top={top} {...(loaded === null ? { foot: <SiteAction action={{ label: s.common.retry, onClick: reload }} /> } : {})}>
        <SiteNotice tone={loaded === null ? 'problem' : 'note'} text={loaded === null ? (failure ?? s.common.loadFailed) : s.common.loading} />
      </SiteFrame>
    );

  const to = loaded.places.find((row) => row.stockLocationId === toId) ?? null;
  if (recorded?.kind === 'done' && to !== null)
    return (
      <SiteFrame title={s.send.recorded} top={top} foot={<SiteAction action={{ label: s.common.another, onClick: startAgain }} />}>
        <SiteHeading level="page" title={s.send.recorded} lead={s.send.recordedLead(to.name, lines.length)} />
        <WhereLine where={where.now} />
      </SiteFrame>
    );

  const onHandOf = (line: KeyedLine) => {
    const baseUnits = loaded.held[line.item.stockItemId]?.baseUnits ?? 0;
    return s.common.onHand(`${station.format.count(baseUnits)} ${s.common.baseUnit[line.item.baseUnit]}`);
  };
  const send = async () => {
    setProblem(null);
    if (to === null) { setProblem(s.send.needsTo); return; }
    if (lines.length === 0) { setProblem(s.common.needsLines); return; }
    const quantities = lines.map((line) => ({ line, quantity: quantityOf(line) }));
    if (quantities.some((line) => line.quantity === null)) { setProblem(s.common.needsQuantity); return; }
    setSending(true);
    const gpsReading = gpsReadingOf(await where.forRecord());
    const answer = await wmsAsStation.issue(
      station,
      'send transfer',
      {
        stockLocationId: here,
        gpsReading,
        toStockLocationId: to.stockLocationId,
        lines: quantities.map(({ line, quantity }) => ({ stockItemId: line.item.stockItemId, baseUnits: quantity?.baseUnits ?? 0, pack: quantity?.pack ?? null })),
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
  const action: SiteActionState = sending ? { waiting: s.common.recording } : { label: s.send.record, onClick: () => void send() };

  return (
    <SiteFrame title={s.send.title} top={top} foot={<SiteAction action={action} />}>
      <StationPlace station={station} />
      <WhereLine where={where.now} />
      <SiteHeading title={s.send.to} {...(to === null ? {} : { aside: to.name })} />
      <SiteChoices
        label={s.send.to}
        tone="ink"
        columns={2}
        choices={loaded.places.map((row) => ({ id: row.stockLocationId, label: row.name, state: row.stockLocationId === toId ? 'on' : 'off' }))}
        onPick={setToId}
      />
      {loaded.items.length === 0 ? (
        <SiteNotice tone="note" text={s.send.nothingOnHand} />
      ) : (
        <FindStockItem
          items={loaded.items}
          typed={itemTyped}
          onType={setItemTyped}
          onAdd={(line) => {
            setLines((was) => [...was, line]);
          }}
        />
      )}
      <KeyedLines lines={lines}>
        {(line) => (
          <LineEditor
            key={line.key}
            line={line}
            aside={onHandOf(line)}
            onChange={(changed) => {
              setLines((was) => was.map((held) => (held.key === changed.key ? changed : held)));
            }}
            onRemove={() => {
              setLines((was) => was.filter((held) => held.key !== line.key));
            }}
          />
        )}
      </KeyedLines>
      {problem === null ? null : <SiteNotice text={problem} />}
    </SiteFrame>
  );
}
