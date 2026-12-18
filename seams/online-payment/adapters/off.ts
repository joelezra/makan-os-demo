import type { OnlinePaymentAdapter } from '../port/index.ts';

/**
 * ONLINE_PAYMENT=off: the cloud takes no online payment and fakes nothing.
 * Opening a checkout answers `online payment off`; with no checkout ever opened
 * there is nothing to resolve, capture or release (`unresolved`), nothing to
 * refund (`refused`), and no webhook it signs (null).
 */
export const offAdapter: OnlinePaymentAdapter = {
  open: () => Promise.resolve({ status: 'online payment off' }),
  resolve: () => Promise.resolve({ status: 'unresolved' }),
  capture: () => Promise.resolve({ status: 'unresolved' }),
  release: () => Promise.resolve({ status: 'unresolved' }),
  refund: () => Promise.resolve({ status: 'refused' }),
  hear: () => null,
  railBrand: 'off',
  mode: 'test',
};
