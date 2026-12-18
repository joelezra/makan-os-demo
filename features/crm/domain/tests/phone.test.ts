import { describe, expect, it } from 'vitest';
import { countryOfPhone, dialCountries, parseInternationalPhone, parsePhoneInput, phoneMasked, phoneShown } from '../values.ts';

describe('parsePhoneInput: a phone as a person types it, in the market of the page', () => {
  it('Malaysia reads a national number as Malaysian and takes 01x mobiles only, as before markets', () => {
    expect(parsePhoneInput('012-345 6789', 'MY')).toEqual({ e164: '+60123456789', display: '012-345 6789', mobile: true });
    expect(parsePhoneInput('03-2345 6789', 'MY')).toMatchObject({ e164: '+60323456789', mobile: false });
    expect(parsePhoneInput('012-345 6789', undefined)).toEqual(parsePhoneInput('012-345 6789', 'MY'));
  });

  it('Singapore reads a national number as Singaporean and takes 8xxx and 9xxx mobiles', () => {
    expect(parsePhoneInput('9123 4567', 'SG')).toEqual({ e164: '+6591234567', display: '9123 4567', mobile: true });
    expect(parsePhoneInput('8123 4567', 'SG')).toMatchObject({ e164: '+6581234567', mobile: true });
    expect(parsePhoneInput('6123 4567', 'SG')).toMatchObject({ e164: '+6561234567', mobile: false });
    expect(parsePhoneInput('9123 4567', 'MY')).toMatchObject({ e164: '+6091234567', mobile: false });
  });

  it("a number of another country, with its country code, is taken as given and said back internationally, in either market", () => {
    expect(parsePhoneInput('+65 9123 4567', 'MY')).toEqual({ e164: '+6591234567', display: '+65 9123 4567', mobile: true });
    expect(parsePhoneInput('+60 12-345 6789', 'SG')).toEqual({ e164: '+60123456789', display: '+60 12 345 6789', mobile: true });
    expect(parsePhoneInput('call me maybe', 'SG')).toBeNull();
  });
});

describe('parseInternationalPhone: the wire takes international form only', () => {
  it('takes + and the country code from any market, and refuses a national number', () => {
    expect(parseInternationalPhone('+60 12-345 6789')).toBe('+60123456789');
    expect(parseInternationalPhone(' +6591234567 ')).toBe('+6591234567');
    expect(parseInternationalPhone('012-345 6789')).toBeNull();
    expect(parseInternationalPhone('+60 1')).toBeNull();
  });
});

describe('the country picked beside the field', () => {
  it('reads a national number in the picked country, said back internationally when it is not the market', () => {
    expect(parsePhoneInput('9123 4567', 'MY', 'SG')).toEqual({ e164: '+6591234567', display: '+65 9123 4567', mobile: true });
    expect(parsePhoneInput('012-345 6789', 'MY', 'MY')).toEqual(parsePhoneInput('012-345 6789', 'MY'));
    expect(parsePhoneInput('012-345 6789', 'MY', 'XX')).toEqual(parsePhoneInput('012-345 6789', 'MY'));
  });

  it('lists every country with its dial code, Malaysia +60 and Singapore +65 among them', () => {
    expect(dialCountries()).toEqual(expect.arrayContaining([{ code: 'MY', dial: '60' }, { code: 'SG', dial: '65' }, { code: 'GB', dial: '44' }]));
  });

  it('names the country of a phone, masked or whole, from its dial code', () => {
    expect(countryOfPhone('+6012****789')).toBe('MY');
    expect(countryOfPhone('+6591234567')).toBe('SG');
    expect(countryOfPhone('+4479****456')).toBe('GB');
    expect(countryOfPhone('+1415****567')).toBe('US');
    expect(countryOfPhone('+')).toBeNull();
  });
});

describe('phoneMasked: a masked phone in the groups its full phone is shown in', () => {
  it('keeps every digit and star in order, spaced as phoneShown spaces the full phone', () => {
    expect(phoneShown('+60125550103')).toBe('+60 12 555 0103');
    expect(phoneMasked('+6012****103')).toBe('+60 12 *** *103');
    expect(phoneShown('+601123456789')).toBe('+60 11 2345 6789');
    expect(phoneMasked('+6011*****789')).toBe('+60 11 **** *789');
    expect(phoneShown('+6591234567')).toBe('+65 9123 4567');
    expect(phoneMasked('+6591***567')).toBe('+65 91** *567');
  });

  it('is as given when it is no phone libphonenumber can group', () => {
    for (const masked of ['****', '', 'Erased']) expect(phoneMasked(masked)).toBe(masked);
  });
});
