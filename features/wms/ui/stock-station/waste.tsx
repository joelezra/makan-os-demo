import { useCallback, useState } from 'react';
import { NoLongerAuthorised, PhotoTaker, SiteAction, SiteChoices, SiteFrame, SiteHeading, SiteNotice, SiteTopBar, StationPlace, SummaryCard, WhereLine, gpsReadingOf, navigate, rowsOf, shrinkPhoto, uploadStationPhoto, useBoundStation, useWhere, type SiteActionState, type TakenPhoto } from '@makan/command-center/kit/stock-station';
import { href } from '@makan/contracts/client';
import { MOST_PROOF, STARTING_WASTE_REASONS, WASTE_PHOTO_LONGEST_SIDE, routes } from '../../domain/values.ts';
import { FindStockItem, LineEditor } from './lines.tsx';
import { quantityOf, recordedOf, stockItemsInUse, useCommandId, useLoaded, wms, wmsAsStation, type KeyedLine, type Recorded } from './shared.ts';
import { s } from './strings.ts';

const FEATURE = 'wms';
const SLOT = 'waste-photo';
const RECENT = 12;

interface SentPhoto extends TakenPhoto {
  readonly mediaId: string;
}

/**
 * Waste thrown away at the phone's stock location (wms.md 4.4), one stock
 * item at a time: found by name, its weight read off the scale, the reason
 * picked from the group's list and photos of it on the scale (at least one),
 * each sent as it is taken. Recorded as the station (`record waste`), the
 * photos as its proof, each showing the reading; stock on hand here goes
 * down at once, and a manager signs it off at night with the photos. Below,
 * what was logged here lately and whether it was signed off.
 */
export default function LogWaste() {
  const station = useBoundStation();
  const where = useWhere();
  const here = station.binding.stockLocationId;
  const read = useCallback(async () => {
    const [items, reasons, recent] = await Promise.all([
      stockItemsInUse(station),
      wms.show(station.binding.groupId, 'waste-reasons', {}, station.as).then(rowsOf),
      wms.show(station.binding.groupId, 'waste-records', { stockLocationId: here, limit: RECENT }, station.as).then(rowsOf),
    ]);
    return { items, reasons: reasons[0]?.reasons ?? STARTING_WASTE_REASONS, recent };
  }, [station, here]);
  const { loaded, failure, reload } = useLoaded(read);
  const [itemTyped, setItemTyped] = useState('');
  const [line, setLine] = useState<KeyedLine | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [photos, setPhotos] = useState<readonly SentPhoto[]>([]);
  const [sendingPhoto, setSendingPhoto] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState<Recorded | null>(null);
  const [lastLogged, setLastLogged] = useState<{ readonly item: string; readonly quantity: string } | null>(null);
  const commandId = useCommandId();
  const home = () => {
    navigate(href(routes.stockStation, {}));
  };
  const startAgain = () => {
    setLine(null);
    setReason(null);
    setPhotos([]);
    setProblem(null);
    setRecorded(null);
    reload();
  };

  if (recorded?.kind === 'unbound') return <NoLongerAuthorised />;
  const top = <SiteTopBar step={s.waste.step} title={s.waste.title} backLabel={s.common.back} onBack={home} />;
  if (loaded === undefined || loaded === null)
    return (
      <SiteFrame title={s.waste.title} top={top} {...(loaded === null ? { foot: <SiteAction action={{ label: s.common.retry, onClick: reload }} /> } : {})}>
        <SiteNotice tone={loaded === null ? 'problem' : 'note'} text={loaded === null ? (failure ?? s.common.loadFailed) : s.common.loading} />
      </SiteFrame>
    );

  const amountOf = (baseUnits: number, baseUnit: keyof typeof s.common.baseUnit) => `${station.format.count(baseUnits)} ${s.common.baseUnit[baseUnit]}`;
  const reasonName = (key: string) => loaded.reasons.find((each) => each.reason === key)?.name ?? key;
  const itemName = (stockItemId: string) => loaded.items.find((item) => item.stockItemId === stockItemId)?.name ?? stockItemId;
  const recent = (
    <>
      <SiteHeading title={s.waste.recent} />
      {loaded.recent.length === 0 ? (
        <SiteNotice tone="note" text={s.waste.none} />
      ) : (
        <SummaryCard
          lines={loaded.recent.map((row) => ({
            key: row.movementId,
            name: itemName(row.stockItemId),
            detail: s.waste.entry(amountOf(row.baseUnits, row.baseUnit), reasonName(row.reason), station.format.time(row.recordedAt)),
            amount: row.signedOff === null ? s.waste.waiting : s.waste.signedOff,
          }))}
        />
      )}
    </>
  );

  if (recorded?.kind === 'done' && lastLogged !== null)
    return (
      <SiteFrame title={s.waste.recorded} top={top} foot={<SiteAction action={{ label: s.common.another, onClick: startAgain }} />}>
        <SiteHeading level="page" title={s.waste.recorded} lead={s.waste.recordedLead(lastLogged.item, lastLogged.quantity)} />
        <WhereLine where={where.now} />
        {recent}
      </SiteFrame>
    );

  const take = async (picture: File) => {
    setProblem(null);
    setSendingPhoto(true);
    const shrunk = await shrinkPhoto(picture, WASTE_PHOTO_LONGEST_SIDE);
    const sent = await uploadStationPhoto(station, FEATURE, SLOT, shrunk).catch(() => null);
    setSendingPhoto(false);
    if (sent === null || !sent.ok) {
      setProblem(s.waste.photoFailed);
      return;
    }
    setPhotos((was) => [...was, { key: sent.mediaId, mediaId: sent.mediaId, url: URL.createObjectURL(shrunk) }]);
  };

  const log = async () => {
    setProblem(null);
    if (line === null) { setProblem(s.waste.needsItem); return; }
    const quantity = quantityOf(line);
    if (quantity === null) { setProblem(s.common.needsQuantity); return; }
    if (reason === null) { setProblem(s.waste.needsReason); return; }
    if (photos.length === 0) { setProblem(s.waste.needsPhoto); return; }
    setRecording(true);
    const gpsReading = gpsReadingOf(await where.forRecord());
    const answer = await wmsAsStation.issue(
      station,
      'record waste',
      {
        stockLocationId: here,
        stockItemId: line.item.stockItemId,
        baseUnits: quantity.baseUnits,
        pack: quantity.pack,
        reason,
        proof: photos.map((photo) => ({ mediaId: photo.mediaId, kind: 'photo' as const, shows: 'reading' as const, lineNumber: null })),
        gpsReading,
      },
      commandId.id(),
    );
    const result = recordedOf(answer);
    commandId.settle(result);
    setRecording(false);
    if (result.kind === 'refused' || result.kind === 'failed') {
      setProblem(result.words);
      return;
    }
    setLastLogged({ item: line.item.name, quantity: amountOf(quantity.baseUnits, line.item.baseUnit) });
    setRecorded(result);
    reload();
  };

  const action: SiteActionState = recording ? { waiting: s.common.recording } : sendingPhoto ? { waiting: s.waste.sendingPhotos } : { label: s.waste.record, onClick: () => void log() };

  return (
    <SiteFrame title={s.waste.title} top={top} foot={<SiteAction action={action} />}>
      <StationPlace station={station} />
      <WhereLine where={where.now} />
      <SiteHeading title={s.waste.item} {...(line === null ? {} : { aside: line.item.name })} />
      {line === null ? (
        <FindStockItem items={loaded.items} typed={itemTyped} onType={setItemTyped} onAdd={setLine} />
      ) : (
        <LineEditor
          line={line}
          aside={s.waste.weight}
          onChange={setLine}
          onRemove={() => {
            setLine(null);
          }}
        />
      )}
      <SiteHeading title={s.waste.reason} {...(reason === null ? {} : { aside: reasonName(reason) })} />
      <SiteChoices label={s.waste.reason} tone="ink" columns={2} choices={loaded.reasons.map((each) => ({ id: each.reason, label: each.name, state: each.reason === reason ? 'on' : 'off' }))} onPick={setReason} />
      <SiteHeading title={s.waste.photos} lead={s.waste.photosLead} />
      <PhotoTaker
        label={s.waste.photos}
        takeLabel={photos.length === 0 ? s.waste.takePhoto : s.waste.takeAnother}
        removeLabel={s.waste.removePhoto}
        photos={photos}
        most={MOST_PROOF.photo}
        busy={sendingPhoto || recording}
        onTake={(picture) => void take(picture)}
        onRemove={(key) => {
          setPhotos((was) => was.filter((photo) => photo.key !== key));
        }}
      />
      {problem === null ? null : <SiteNotice text={problem} />}
      {recent}
    </SiteFrame>
  );
}
