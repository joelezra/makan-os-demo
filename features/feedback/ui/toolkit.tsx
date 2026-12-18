import { useCallback, useEffect, useRef, useState } from 'react';
import { Countdown, DockAction, DockBar, DockSheet, FloatingDock, GlassLayer, GlassNotice, RecordingCapsule, RegionPicker, capturePage, type LayerProps, type Region } from '@makan/command-center/kit';
import type { Market } from '@makan/contracts/client';
import { ORGANISATION } from '../../organisation/domain/values.ts';
import { Compose, type Capture } from './compose.tsx';
import { startRecording } from './context.ts';
import { Mine } from './mine.tsx';
import { Recorder, recordingKind, type RecorderState } from './record.ts';
import { t } from './strings.ts';
import { organisation } from './reads.ts';

/**
 * The feedback toolkit, for staff the group shows it to (ui/index.ts
 * decides before this module loads): the kit's floating glass pill over
 * every page, opening into Snip, Record and My feedback. Cmd+Shift+F
 * (Ctrl+Shift+F) opens and closes it; Escape closes it or cancels a snip.
 * The kit leaves the layer out of a snip; a screen recording shrinks it to
 * a dot, and a dialog of the page's own hides it until it closes.
 */
type Mode =
  | { readonly is: 'closed' }
  | { readonly is: 'open'; readonly mine: boolean }
  | { readonly is: 'snipping' }
  | { readonly is: 'busy' }
  | { readonly is: 'countdown'; readonly left: number }
  | { readonly is: 'recording'; readonly state: RecorderState }
  | { readonly is: 'compose'; readonly capture: Capture }
  | { readonly is: 'notice'; readonly words: string };

const SPOT_KEY = 'makan.feedback.spot';
const isMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);
const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });

/** Whether the page shows a dialog of its own (the layer's panel aside): the pill steps out of its way until it closes. */
function usePageDialog(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const look = () => {
      setShown([...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some((element) => element.closest('[data-capture-skip]') === null));
    };
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
    };
  }, []);
  return shown;
}

export default function Toolkit({ staff }: LayerProps) {
  const [mode, setMode] = useState<Mode>({ is: 'closed' });
  const [market, setMarket] = useState<Market | null>(null);
  const recorder = useRef<Recorder | null>(null);
  const kind = useRef(recordingKind());

  useEffect(() => {
    startRecording();
    void organisation.show(staff.groupId, ORGANISATION.market)
      .then((answer) => {
        const row = answer.outcome === 'rows' ? answer.rows[0] : undefined;
        setMarket(row?.market ?? null);
      })
      .catch(() => undefined);
  }, [staff.groupId]);

  const close = useCallback(() => {
    setMode({ is: 'closed' });
  }, []);

  const snip = useCallback(async (region?: Region) => {
    setMode({ is: 'busy' });
    await nextFrame();
    try {
      setMode({ is: 'compose', capture: { kind: 'snip', picture: await capturePage(region) } });
    } catch {
      setMode({ is: 'notice', words: t.snip.failed });
    }
  }, []);

  const record = useCallback(async () => {
    const voice = kind.current === 'voice';
    // Out of the way while the browser asks for the screen or the microphone, and for the voice note's picture.
    setMode({ is: 'busy' });
    await nextFrame();
    const picture = voice ? await capturePage().catch(() => null) : null;
    const next = new Recorder(kind.current, (state) => {
      setMode({ is: 'recording', state });
    });
    try {
      await next.open();
    } catch {
      next.release();
      setMode({ is: 'notice', words: voice ? t.record.voiceDenied : t.record.denied });
      return;
    }
    recorder.current = next;
    if (!voice) {
      for (const left of [3, 2, 1]) {
        setMode({ is: 'countdown', left });
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    }
    const recorded = await next.start().catch(() => null);
    recorder.current = null;
    if (recorded === null || recorded.blob.size === 0) {
      setMode({ is: 'notice', words: voice ? t.record.voiceDenied : t.record.denied });
      return;
    }
    setMode({ is: 'compose', capture: voice && picture !== null ? { kind: 'voice', picture, recording: recorded } : { kind: 'screen', recording: recorded } });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setMode((current) => (current.is === 'closed' || current.is === 'notice' ? { is: 'open', mine: false } : current.is === 'open' ? { is: 'closed' } : current));
        return;
      }
      if (event.key === 'Escape') setMode((current) => (current.is === 'open' || current.is === 'snipping' || current.is === 'notice' ? { is: 'closed' } : current));
    };
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (mode.is !== 'notice') return;
    const timer = setTimeout(close, 4000);
    return () => {
      clearTimeout(timer);
    };
  }, [mode, close]);

  useEffect(() => () => recorder.current?.release(), []);

  const open = mode.is === 'open';
  const pageDialog = usePageDialog();
  const recording = mode.is === 'recording' ? mode.state : null;
  return (
    <GlassLayer>
      <FloatingDock
        label={t.pill.open}
        hint={`${t.pill.moveHint} ${isMac() ? 'Cmd+Shift+F' : 'Ctrl+Shift+F'}`}
        panelLabel={t.pill.open}
        handle={{ show: t.pill.show, hide: t.pill.hide }}
        storageKey={SPOT_KEY}
        open={open}
        onOpenChange={(next) => {
          setMode(next ? { is: 'open', mine: false } : { is: 'closed' });
        }}
        hidden={mode.is === 'snipping' || mode.is === 'busy' || mode.is === 'compose' || mode.is === 'countdown' || (pageDialog && !open)}
        {...(recording !== null && {
          capsule: (
            <RecordingCapsule
              seconds={recording.seconds}
              limit={recording.limit}
              paused={recording.phase === 'paused'}
              labels={t.record}
              onPause={() => recorder.current?.pause()}
              onResume={() => recorder.current?.resume()}
              onStop={() => {
                void recorder.current?.stop();
              }}
            />
          ),
        })}
      >
        <DockBar closeLabel={t.pill.close} onClose={close}>
          <DockAction
            glyph="snip"
            label={t.pill.snip}
            onClick={() => {
              setMode({ is: 'snipping' });
            }}
          />
          <DockAction glyph={kind.current === 'screen' ? 'record' : 'voice'} label={kind.current === 'screen' ? t.pill.record : t.pill.voice} onClick={() => void record()} />
          <DockAction
            glyph="list"
            label={t.pill.mine}
            pressed={mode.is === 'open' && mode.mine}
            onClick={() => {
              setMode((current) => (current.is === 'open' ? { is: 'open', mine: !current.mine } : current));
            }}
          />
        </DockBar>
        {mode.is === 'open' && mode.mine && (
          <DockSheet>
            <Mine staff={staff} market={market} />
          </DockSheet>
        )}
      </FloatingDock>

      {mode.is === 'snipping' && (
        <RegionPicker
          hint={matchMedia('(pointer: coarse)').matches ? t.snip.hintTouch : t.snip.hint}
          cancelLabel={t.snip.cancel}
          onCancel={close}
          onPick={(region) => {
            void snip(region);
          }}
        />
      )}
      {mode.is === 'countdown' && <Countdown label={t.record.countdown} value={mode.left} />}
      {mode.is === 'notice' && <GlassNotice>{mode.words}</GlassNotice>}
      {mode.is === 'compose' && <Compose capture={mode.capture} staff={staff} market={market} onClose={close} />}
    </GlassLayer>
  );
}
