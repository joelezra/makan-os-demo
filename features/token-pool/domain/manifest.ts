import { declareFeature, defineFeature, down } from '@makan/contracts';
import { DeleteToken, MakeTokens, PrintStickers, commands } from './commands.ts';
import { decider } from './decider.ts';
import { StickersPrinted, TokenDeleted, TokenRestored, TokenRetired, TokensAdded, TokensMade, events } from './events.ts';
import { projections } from './projections.ts';

/**
 * The declaration: every command with what it emits and refuses (fnb-pos
 * docs/spec/token-pool-page.md round 3). A manager's commands, each about one
 * outlet; a cashier is refused by the commands' staff gate. The made and
 * deleted events go down to the outlet's kiosks, which check a scanned code
 * against them; a print stays in the cloud, where it is recorded.
 */
export const declared = declareFeature(commands, events)({
  name: 'token-pool',
  pillar: 'POS',
  intent: "Each outlet's token pool: the buzzers and clips its kiosks accept. A manager makes them by how many, each with the lowest free number and a fresh QR code, deletes one, and prints their stickers.",
  commands: {
    'make tokens': { command: MakeTokens, emits: ['tokens made'], refuses: ['unknown outlet', 'too many at once', 'not enough numbers'] },
    'delete token': { command: DeleteToken, emits: ['token deleted'], refuses: ['unknown outlet', 'no such token'] },
    'print stickers': { command: PrintStickers, emits: ['stickers printed'], refuses: ['unknown outlet', 'nothing to print'] },
  },
  events: {
    'tokens made': TokensMade,
    'token deleted': TokenDeleted,
    'stickers printed': StickersPrinted,
    // Read only: stored before round 3, never emitted again and folded by no projection.
    'tokens added': TokensAdded,
    'token retired': TokenRetired,
    'token restored': TokenRestored,
  },
});

export const manifest = defineFeature(declared, { decider, records: [], projections, processes: [], seams: [], consumes: [], toStations: [down(TokensMade), down(TokenDeleted)] });
