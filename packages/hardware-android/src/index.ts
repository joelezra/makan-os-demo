/**
 * The station's Kotlin hardware modules, as JS sees them. Each is an Expo
 * module (android/, autolinked into the station's Android build) found on
 * `globalThis.expo.modules` where the build carries it, and absent elsewhere
 * (a laptop browser, Node tests): there the station runs the emulators.
 */

/** How opening a USB serial line went. */
export type UsbSerialOpen = 'open' | 'absent' | 'no-permission' | 'failed';

/**
 * One USB device, by its vendor and product id. `ch340`: a WCH CH340 serial
 * cable, set up at `baudRate` 8N1 (the scale's). `none`: plain bulk endpoints
 * on interface `interfaceIndex` (the X990's 0), no set-up.
 */
export type UsbSerialDevice =
  | { readonly vendorId: number; readonly productId: number; readonly setup: 'ch340'; readonly baudRate: number }
  | { readonly vendorId: number; readonly productId: number; readonly setup: 'none'; readonly interfaceIndex: number };

/** A USB line (UsbSerialModule.kt): open it, then its bytes arrive until it closes under you. */
export interface UsbSerialLine {
  open(): Promise<UsbSerialOpen>;
  /** One bulk write: resolves with how many bytes the device took; rejects when the line is not open or the write failed. */
  write(bytes: Uint8Array): Promise<number>;
  close(): void;
  onBytes(listener: (chunk: Uint8Array) => void): () => void;
  onClosed(listener: () => void): () => void;
}

interface Subscription {
  remove(): void;
}

interface LineEvent {
  readonly vendorId: number;
  readonly productId: number;
}

interface NativeUsbSerial {
  open(vendorId: number, productId: number, interfaceIndex: number, setup: 'ch340' | 'none', baudRate: number): Promise<UsbSerialOpen>;
  write(vendorId: number, productId: number, bytes: readonly number[]): Promise<number>;
  close(vendorId: number, productId: number): void;
  addListener(event: 'onBytes', listener: (event: LineEvent & { readonly bytes: readonly number[] }) => void): Subscription;
  addListener(event: 'onClosed', listener: (event: LineEvent) => void): Subscription;
}

const native = (): NativeUsbSerial | undefined => (globalThis as { readonly expo?: { readonly modules?: { readonly MakanUsbSerial?: NativeUsbSerial } } }).expo?.modules?.MakanUsbSerial;

/** The USB line to `device`, or undefined where this build has no USB serial module. The module holds one line per vendor:product. */
export function usbSerial(device: UsbSerialDevice): UsbSerialLine | undefined {
  const module = native();
  if (module === undefined) return undefined;
  const { vendorId, productId } = device;
  const mine = (event: LineEvent) => event.vendorId === vendorId && event.productId === productId;
  return {
    open: () => (device.setup === 'ch340' ? module.open(vendorId, productId, -1, 'ch340', device.baudRate) : module.open(vendorId, productId, device.interfaceIndex, 'none', 0)),
    async write(bytes) {
      const taken = await module.write(vendorId, productId, Array.from(bytes));
      if (taken < 0) throw new Error('USB write failed or the line is not open');
      return taken;
    },
    close: () => {
      module.close(vendorId, productId);
    },
    onBytes(listener) {
      const subscription = module.addListener('onBytes', (event) => {
        if (mine(event)) listener(Uint8Array.from(event.bytes));
      });
      return () => {
        subscription.remove();
      };
    },
    onClosed(listener) {
      const subscription = module.addListener('onClosed', (event) => {
        if (mine(event)) listener();
      });
      return () => {
        subscription.remove();
      };
    },
  };
}

/** The keys a keyboard-wedge scanner types (KeyWedgeModule.kt): printable keys and Enter ("\n"), taken before any view or input method sees them. */
export interface KeyCatcher {
  onKeys(listener: (text: string) => void): () => void;
}

interface NativeKeyWedge {
  start(): boolean;
  addListener(event: 'onKeys', listener: (event: { readonly text: string }) => void): Subscription;
}

const nativeKeys = (): NativeKeyWedge | undefined => (globalThis as { readonly expo?: { readonly modules?: { readonly MakanKeyWedge?: NativeKeyWedge } } }).expo?.modules?.MakanKeyWedge;

/** The station's key catcher, started, or undefined where this build has none (a laptop browser, Node tests). */
export function keyCatcher(): KeyCatcher | undefined {
  const module = nativeKeys();
  if (module === undefined) return undefined;
  module.start();
  return {
    onKeys(listener) {
      const subscription = module.addListener('onKeys', (event) => {
        listener(event.text);
      });
      return () => {
        subscription.remove();
      };
    },
  };
}
