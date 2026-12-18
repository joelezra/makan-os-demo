import { useEffect, useRef, useState } from 'react';
import { Buttons, Heading, KioskButton, KioskScreen, Notice, NumberEntry, NumberPad, ScanStage, Sheet, Small, TagStep, TagSteps, TagsFoot, TagsPage, Toast, formatMoney, useBinding, useCopy, useRows, useScannerConnected, useScans, type ScreenProps } from '@makan/station/kit';
import { poolKey, tokenPool } from '../../token-pool/domain/index.ts';
import { parseTagNumber, readScan, type TagNumber } from '../domain/values.ts';
import { copy } from './copy.ts';
import { useLateMember } from './off-step-scans.ts';
import { useOrder } from './order-state.ts';
import { useBill } from './payment-state.ts';

/** What the page asks for: the buzzer, or the clip of one bowl (by its id). */
type Tag = 'buzzer' | { readonly bowlId: string };

const sameTag = (a: Tag | undefined, b: Tag) => (a === 'buzzer' || b === 'buzzer' ? a === b : a?.bowlId === b.bowlId);

/** The one line about the last scan that did not move the diner on (a member QR gets the member toast instead): a buzzer or clip code the outlet's pool does not hold is `not here`; a clip on an order with no bowl is `no clip needed`. */
type TagsNote = 'voucher card' | 'unknown' | 'buzzer not here' | 'clip not here' | 'no clip needed';

const NOTE_WORD = { 'voucher card': 'voucherHere', unknown: 'unknownTag', 'buzzer not here': 'buzzerNotHere', 'clip not here': 'clipNotHere', 'no clip needed': 'noClipNeeded' } as const;

/** Typing a number opens only after this long with nothing scanned (Joel 2026-11-17), or at once when the scanner does not answer. */
const TYPE_AFTER_SECONDS = 10;
/** Both set on this visit: the ticks stay up this long, then the page goes on to payment by itself. */
const GO_ON_AFTER_MS = 1500;

/**
 * Before paying, on one page (Joel 2026-11-17): the diner takes a buzzer
 * (one an order) and scans it, then a clip for each bowl, in the bowls'
 * order, and scans each. The picture on top shows the one to scan now. A
 * buzzer code sets the buzzer and a clip code the clip of the bowl asked for
 * next; a clip number already on another bowl of the order is refused: that
 * bowl keeps waiting for its own clip, and the diner is told which bowl has
 * it. A number can be typed only once the scan has
 * had its chance: ten seconds with nothing scanned, or a scanner that does
 * not answer. With both set on this visit the page goes on to payment by
 * itself; a diner who comes Back finds Pay instead, and Change on each. The
 * numbers live in the order session only.
 */
export function Tags({ go }: ScreenProps) {
  const say = useCopy(copy);
  const { market, outletId } = useBinding();
  // The outlet's live buzzers and clips (token-pool-page.md section 5): a scan is taken only by its code, and the number shown is the token's.
  const pools = useRows(tokenPool);
  const live = (kind: 'buzzer' | 'clip') => pools?.get(poolKey(outletId, kind))?.tokens ?? [];
  const numberOf = (kind: 'buzzer' | 'clip', code: string) => live(kind).find((token) => token.code === code)?.number as TagNumber | undefined;
  const order = useOrder();
  // The bill's rounded due, as Pay shows it and the terminal is asked for it.
  const due = useBill(order.draftId, order.draft)?.tenders.due;
  const scanner = useScannerConnected();
  const [note, setNote] = useState<TagsNote>();
  const lateMember = useLateMember();
  const [typing, setTyping] = useState<{ readonly tag: Tag; readonly digits: string }>();
  const [taken, setTaken] = useState<{ readonly n: number; readonly b: number }>();
  const bowls = order.draft?.bowls ?? [];
  const nextClip = bowls.find((bowl) => order.clips[bowl.bowlId] === undefined);
  const active: Tag | undefined = order.buzzer === undefined ? 'buzzer' : nextClip === undefined ? undefined : { bowlId: nextClip.bowlId };
  // Several bowls make many rows: the picture and the rows shrink so every row fits with no scroll.
  const compact = bowls.length > 2;
  const scanKind = active === 'buzzer' || bowls.length === 0 ? 'buzzer' : 'clip';
  const activeKey = active === undefined ? undefined : active === 'buzzer' ? 'buzzer' : active.bowlId;
  /** Set a clip on a bowl. A number already on another bowl of this order is refused: one clip names one bowl, so the diner is told which bowl has it and takes another. */
  const putClip = (bowlId: string, clip: TagNumber): boolean => {
    const other = bowls.findIndex((bowl) => bowl.bowlId !== bowlId && order.clips[bowl.bowlId] === clip);
    if (other !== -1) {
      setTaken({ n: clip, b: other + 1 });
      return false;
    }
    setTaken(undefined);
    order.setClip(bowlId, clip);
    return true;
  };
  // The wait before typing: counted from when this step became the one to scan, and again from each scan that sets a buzzer or a clip.
  const [waited, setWaited] = useState(0);
  const [scans, setScans] = useState(0);
  useEffect(() => {
    setWaited(0);
    if (active === undefined) return;
    const tick = setInterval(() => {
      setWaited((seconds) => Math.min(TYPE_AFTER_SECONDS, seconds + 1));
    }, 1000);
    return () => {
      clearInterval(tick);
    };
  }, [activeKey, scans]);
  // Going on by itself only when the last one was set here: a diner who came Back to change one is not thrown forward.
  const arrivedDone = useRef(active === undefined).current;
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (active !== undefined || arrivedDone || changed) return;
    const next = setTimeout(() => {
      go('pay');
    }, GO_ON_AFTER_MS);
    return () => {
      clearTimeout(next);
    };
  }, [activeKey, arrivedDone, changed, go]);
  useScans((code) => {
    const read = readScan(code);
    switch (read.kind) {
      case 'buzzer': {
        const number = numberOf('buzzer', read.code);
        if (number === undefined) {
          setNote('buzzer not here');
          return;
        }
        setScans((count) => count + 1);
        order.setBuzzer(number);
        setNote(undefined);
        return;
      }
      case 'clip': {
        if (bowls.length === 0) {
          setNote('no clip needed');
          return;
        }
        const number = numberOf('clip', read.code);
        if (number === undefined) {
          setNote('clip not here');
          return;
        }
        const bowlId = active !== undefined && active !== 'buzzer' ? active.bowlId : nextClip?.bowlId;
        // A clip refused (another bowl has it) sets nothing, so the wait before typing keeps running.
        if (bowlId !== undefined && putClip(bowlId, number)) setScans((count) => count + 1);
        setNote(undefined);
        return;
      }
      case 'member QR':
        lateMember.scanned(code);
        return;
      case 'voucher card':
      case 'unknown':
        setNote(read.kind);
        return;
    }
  });
  const parsed = typing === undefined ? null : parseTagNumber(typing.digits);
  // A typed number must be one of the outlet's live ones of that kind; an outlet with none of a kind takes any number (token-pool-page.md section 5).
  const typingKind = typing?.tag === 'buzzer' ? 'buzzer' : 'clip';
  const notHere = parsed !== null && live(typingKind).length > 0 && !live(typingKind).some((token) => Number(token.number) === Number(parsed));
  const typed = notHere ? null : parsed;
  // Said only once no live number starts with what is typed so far: typing 2 on the way to 21 says nothing.
  const digits = typing?.digits ?? '';
  const sayNotHere = notHere && !live(typingKind).some((token) => {
    const number = String(token.number);
    return number.length > digits.length && (number.startsWith(digits) || number.padStart(3, '0').startsWith(digits));
  });
  const left = TYPE_AFTER_SECONDS - waited;
  const mayType = !scanner || left <= 0;
  const valueOf = (tag: Tag) => (tag === 'buzzer' ? order.buzzer : order.clips[tag.bowlId]);
  const stateOf = (tag: Tag) => (sameTag(active, tag) ? 'on' : valueOf(tag) === undefined ? 'wait' : 'done');
  const change = (tag: Tag) => () => {
    setChanged(true);
    setTaken(undefined);
    if (tag === 'buzzer') order.setBuzzer(undefined);
    else order.setClip(tag.bowlId, undefined);
  };
  return (
    <KioskScreen
      toast={lateMember.toast && <Toast key={lateMember.toast.shown} text={say(lateMember.toast.word)} tone={lateMember.toast.tone} />}
      header={null}
      footer={
        <TagsFoot
          amountLabel={say('toPay')}
          amount={due === undefined ? '' : formatMoney(market, due)}
          {...(active !== undefined && !mayType && { note: say('cannotScan', { n: left }) })}
          back={
            <KioskButton testID="back" label={say('back')} onPress={() => {
                go('order');
              }}
            />
          }
        >
          {active === undefined ? (
            <KioskButton primary testID="pay" label={say('payBtn')} onPress={() => {
                go('pay');
              }}
            />
          ) : (
            mayType && (
              <KioskButton testID="tag-type" label={say('typeNumber')} onPress={() => {
                  setTyping({ tag: active, digits: '' });
                }}
              />
            )
          )}
        </TagsFoot>
      }
      {...(typing !== undefined && {
        sheet: (
          <Sheet>
            <Heading size="sheet">{say(typing.tag === 'buzzer' ? 'typeBuzzer' : 'typeClip')}</Heading>
            <Small align="left">{say('tagHint')}</Small>
            <NumberEntry value={typing.digits} placeholder={say('tagRange')} testID="tag-digits" />
            {typing.digits.length === 3 && parsed === null && <Notice icon="alert" boxed>{say('tagOutOfRange')}</Notice>}
            {sayNotHere && <Notice icon="alert" boxed>{say(typingKind === 'buzzer' ? 'buzzerNumberNotHere' : 'clipNumberNotHere', { n: parsed })}</Notice>}
            <NumberPad backLabel={say('deleteDigit')} full={typing.digits.length >= 3}
              onDigit={(digit) => {
                setTyping({ ...typing, digits: (typing.digits + digit).slice(0, 3) });
              }}
              onBack={() => {
                setTyping({ ...typing, digits: typing.digits.slice(0, -1) });
              }}
            />
            <Buttons>
              <KioskButton testID="tag-cancel" label={say('cancel')} onPress={() => {
                  setTyping(undefined);
                }}
              />
              <KioskButton primary testID="tag-use" label={say('useNumber')} disabled={typed === null}
                onPress={() => {
                  if (typed === null) return;
                  if (typing.tag === 'buzzer') order.setBuzzer(typed);
                  else putClip(typing.tag.bowlId, typed);
                  setTyping(undefined);
                  setNote(undefined);
                }}
              />
            </Buttons>
          </Sheet>
        ),
      })}
    >
      {/* The picture shows what this order scans: an order with no bowl takes only the buzzer, before and after it is scanned. */}
      <ScanStage wide small={compact} kind={scanKind} label={say(scanKind === 'buzzer' ? 'scanDemoBuzzer' : 'scanDemoClip')} />
      <TagsPage title={say(bowls.length === 0 ? 'tagsTitleNoBowl' : 'tagsTitle')}>
        {!scanner && <Notice icon="alert">{say('scannerOff')}</Notice>}
        {note !== undefined && <Notice icon="alert">{say(NOTE_WORD[note])}</Notice>}
        {taken !== undefined && <Notice icon="alert">{say('clipTaken', taken)}</Notice>}
        <TagSteps>
          <TagStep compact={compact} testID="buzzer" {...(bowls.length > 0 && { index: 1 })} state={stateOf('buzzer')} changeLabel={say('change')} onChange={change('buzzer')}
            {...(order.buzzer === undefined ? { title: say('buzzerHead'), note: say('buzzerWhy'), status: say('scanNow') } : { title: say('buzzerDone'), note: say('buzzerDoneNote'), number: order.buzzer })}
          />
          {bowls.map((bowl, index) => {
            const tag = { bowlId: bowl.bowlId };
            const clip = order.clips[bowl.bowlId];
            const named = { n: index + 1, name: bowl.base.name };
            return (
              <TagStep compact={compact} key={bowl.bowlId} testID={`clip-${String(index + 1)}`} index={index + 2} state={stateOf(tag)} changeLabel={say('change')} onChange={change(tag)}
                {...(clip === undefined ? { title: say('clipFor', named), note: say('clipWhy'), status: say(sameTag(active, tag) ? 'scanNow' : 'nextStep') } : { title: say('clipOn', named), note: say('clipDoneNote'), number: clip })}
              />
            );
          })}
        </TagSteps>
      </TagsPage>
    </KioskScreen>
  );
}
