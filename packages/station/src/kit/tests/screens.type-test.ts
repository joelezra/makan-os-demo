import type { ComponentType } from 'react';
import { defineScreens } from '@makan/contracts/client';
import { bindScreens, type ScreenProps } from '../index.ts';

/** T10: a feature binds a screen component to every screen of its values entry and to no other. */
const screens = defineScreens({
  weigh: { kinds: ['unattended'], intent: 'The customer puts the bowl on the scale and sees the price.' },
  checkout: { kinds: ['unattended'], intent: 'Member, vouchers, then pay.' },
});
const Weigh: ComponentType<ScreenProps> = () => null;
const Checkout: ComponentType<ScreenProps> = () => null;

export const bound = bindScreens('probe', screens, { weigh: Weigh, checkout: Checkout });
// @ts-expect-error T10: the checkout screen has no component
export const missing = bindScreens('probe', screens, { weigh: Weigh });
// @ts-expect-error T10: a component bound to a screen the values entry does not declare
export const extra = bindScreens('probe', screens, { weigh: Weigh, checkout: Checkout, receipt: Weigh });
