import { useBinding } from '@makan/station/kit';

/**
 * Whether this kiosk is the demo shop: a test outlet with no real cloud (the
 * laptop app, its emulated cloud and the tests). Only it offers the demo
 * vouchers; a kiosk that syncs with a real cloud (its cloud link a device
 * adapter, HTTPS), test outlet or not, shows only what its cloud answers.
 */
export function useDemoShop(): boolean {
  const { adapters, trading } = useBinding();
  const link = adapters['cloud link'];
  const real = link !== undefined && link !== 'emulator';
  return trading.mode === 'test' && !real;
}
