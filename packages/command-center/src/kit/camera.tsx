import { useEffect, useRef } from 'react';

const FRAME_WIDTH = 640;

/**
 * The device camera, read for a QR code frame by frame while shown:
 * `onScan` gets what a code says each time a different one comes into
 * view, so a code held still is read once. `onUnavailable`
 * when the browser has no camera or the person refused it. The decoder
 * (jsqr) loads with the camera, so a page that never scans never downloads it.
 */
export function Camera({ onScan, onUnavailable }: { readonly onScan: (text: string) => void; readonly onUnavailable: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const handlers = useRef({ onScan, onUnavailable });
  handlers.current = { onScan, onUnavailable };

  useEffect(() => {
    let stream: MediaStream | undefined;
    let frame = 0;
    let last = '';
    const stopping = new AbortController();
    const { signal } = stopping;
    const stop = () => {
      stopping.abort();
      cancelAnimationFrame(frame);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
    void (async () => {
      try {
        const [{ default: decode }, media] = await Promise.all([
          import('jsqr'),
          navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
            audio: false,
          }),
        ]);
        stream = media;
        const element = video.current;
        if (signal.aborted || element === null) {
          stop();
          return;
        }
        element.srcObject = media;
        await element.play();
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        const read = () => {
          if (signal.aborted) return;
          if (context !== null && element.videoWidth > 0) {
            canvas.width = Math.min(FRAME_WIDTH, element.videoWidth);
            canvas.height = Math.round((element.videoHeight * canvas.width) / element.videoWidth);
            context.drawImage(element, 0, 0, canvas.width, canvas.height);
            const found = decode(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
            if (found !== null && found.data !== '' && found.data !== last) {
              last = found.data;
              handlers.current.onScan(found.data);
            }
          }
          frame = requestAnimationFrame(read);
        };
        read();
      } catch {
        if (!signal.aborted) handlers.current.onUnavailable();
        stop();
      }
    })();
    return stop;
  }, []);

  return <video ref={video} className="block aspect-[4/3] w-full rounded-card bg-status-ground object-cover" muted playsInline aria-hidden="true" data-testid="camera" />;
}
