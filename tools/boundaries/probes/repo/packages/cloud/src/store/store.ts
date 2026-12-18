// probe: none
import { identityKey } from './identity-key.ts';
import { reveal } from '../../../contracts/src/reveal.ts';

export const store = { identityKey, phone: reveal('+60123456789') };
