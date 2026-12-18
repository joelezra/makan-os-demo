import { RECORDING_SECONDS, VOICE_SECONDS } from '../domain/values.ts';

/**
 * Recording, by what the browser can do (feature detection, never the user
 * agent): with a fine pointer and `getDisplayMedia`, the screen and the
 * microphone (desktop); otherwise a voice note beside a screenshot (phones,
 * tablets). Both through MediaRecorder, in the first type the browser
 * records that the cloud takes.
 */
export type RecordingKind = 'screen' | 'voice';

export function recordingKind(): RecordingKind {
  // No mediaDevices at all outside a secure context (plain http on a LAN address).
  const display = 'mediaDevices' in navigator && typeof navigator.mediaDevices.getDisplayMedia === 'function';
  return display && matchMedia('(pointer: fine)').matches ? 'screen' : 'voice';
}

const VIDEO_TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'] as const;
const AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'] as const;

function supported(types: readonly string[]): string | undefined {
  return types.find((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type));
}

export interface Recorded {
  readonly blob: Blob;
  /** The type without its codecs, as the cloud's slot names it. */
  readonly contentType: string;
  readonly seconds: number;
}

export type RecorderState = { readonly phase: 'recording' | 'paused'; readonly seconds: number; readonly limit: number };

/**
 * One recording: `open` asks for the streams (the browser's own prompts),
 * `start` begins, `pause`/`resume`, `stop` resolves the recording. It stops by
 * itself at the limit, or when the person ends the share from the browser's bar.
 */
export class Recorder {
  readonly kind: RecordingKind;
  readonly limit: number;
  private streams: MediaStream[] = [];
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private elapsed = 0;
  private resumedAt = 0;
  private timer = 0;
  private finished: Promise<Recorded> | null = null;
  private audio: AudioContext | null = null;
  private readonly onState: (state: RecorderState) => void;
  /** Whether the microphone joined: false when it was refused or missing (the screen still records). */
  microphone = false;

  constructor(kind: RecordingKind, onState: (state: RecorderState) => void) {
    this.kind = kind;
    this.limit = kind === 'screen' ? RECORDING_SECONDS : VOICE_SECONDS;
    this.onState = onState;
  }

  /** Asks for the streams. Throws when the screen (or, for a voice note, the microphone) is refused. */
  async open(): Promise<void> {
    const devices = navigator.mediaDevices;
    if (this.kind === 'voice') {
      const mic = await devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      this.streams.push(mic);
      this.microphone = true;
      return;
    }
    const screen = await devices.getDisplayMedia({ video: { frameRate: 24 }, audio: true, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' } as DisplayMediaStreamOptions);
    this.streams.push(screen);
    const mic = await devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => null);
    if (mic !== null) {
      this.streams.push(mic);
      this.microphone = true;
    }
  }

  private stream(): MediaStream {
    if (this.kind === 'voice') return this.streams[0] ?? new MediaStream();
    const [screen, mic] = this.streams;
    const video = screen?.getVideoTracks() ?? [];
    const sources = [screen, mic].filter((stream): stream is MediaStream => stream !== undefined && stream.getAudioTracks().length > 0);
    if (sources.length <= 1) return new MediaStream([...video, ...(sources[0]?.getAudioTracks() ?? [])]);
    // The tab's sound and the voice, mixed into one track.
    this.audio = new AudioContext();
    const out = this.audio.createMediaStreamDestination();
    for (const source of sources) this.audio.createMediaStreamSource(source).connect(out);
    return new MediaStream([...video, ...out.stream.getAudioTracks()]);
  }

  start(): Promise<Recorded> {
    const mimeType = supported(this.kind === 'screen' ? VIDEO_TYPES : AUDIO_TYPES);
    const recorder = new MediaRecorder(this.stream(), mimeType === undefined ? {} : { mimeType, ...(this.kind === 'screen' && { videoBitsPerSecond: 2_500_000 }) });
    this.recorder = recorder;
    this.finished = new Promise((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) this.chunks.push(event.data);
      };
      recorder.onerror = () => {
        reject(new Error('the recording failed'));
      };
      recorder.onstop = () => {
        const type = (recorder.mimeType || mimeType || (this.kind === 'screen' ? 'video/webm' : 'audio/webm')).split(';')[0] ?? '';
        this.release();
        resolve({ blob: new Blob(this.chunks, { type }), contentType: type, seconds: Math.round(this.seconds() * 10) / 10 });
      };
    });
    for (const track of this.streams[0]?.getVideoTracks() ?? []) {
      track.addEventListener('ended', () => {
        void this.stop();
      });
    }
    recorder.start(1000);
    this.resumedAt = performance.now();
    this.tick();
    return this.finished;
  }

  seconds(): number {
    return this.elapsed + (this.recorder?.state === 'recording' ? (performance.now() - this.resumedAt) / 1000 : 0);
  }

  private tick(): void {
    clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      const seconds = this.seconds();
      if (seconds >= this.limit) void this.stop();
      else this.onState({ phase: this.recorder?.state === 'paused' ? 'paused' : 'recording', seconds, limit: this.limit });
    }, 250);
    this.onState({ phase: 'recording', seconds: this.seconds(), limit: this.limit });
  }

  pause(): void {
    if (this.recorder?.state !== 'recording') return;
    this.elapsed = this.seconds();
    this.recorder.pause();
    this.onState({ phase: 'paused', seconds: this.elapsed, limit: this.limit });
  }

  resume(): void {
    if (this.recorder?.state !== 'paused') return;
    this.resumedAt = performance.now();
    this.recorder.resume();
    this.onState({ phase: 'recording', seconds: this.elapsed, limit: this.limit });
  }

  stop(): Promise<Recorded> | null {
    if (this.recorder !== null && this.recorder.state !== 'inactive') {
      this.elapsed = this.seconds();
      this.recorder.stop();
    }
    clearInterval(this.timer);
    return this.finished;
  }

  /** Ends every track and the mixer: the browser's recording indicator goes away. */
  release(): void {
    clearInterval(this.timer);
    for (const stream of this.streams) for (const track of stream.getTracks()) track.stop();
    void this.audio?.close();
    this.audio = null;
  }
}
