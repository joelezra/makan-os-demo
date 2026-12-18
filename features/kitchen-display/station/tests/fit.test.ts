import { describe, expect, it } from 'vitest';
import { kdsLayout } from '@makan/station/kit';
import { KDS_SCREENS } from '../../domain/values.ts';

const SIZES = KDS_SCREENS.map((s) => [s.width, s.height] as const);

describe('the kitchen display fits the screen it is on', () => {
  for (const textSize of ['standard', 'large'] as const) {
    for (const [width, height] of SIZES) {
      const layout = kdsLayout(width, height, textSize);
      describe(`${String(width)}x${String(height)} at ${textSize} text`, () => {
        it('every order column is at least the readable width at its type size, and one more would not be', () => {
          expect(layout.across).toBeGreaterThanOrEqual(1);
          expect(width / layout.across).toBeGreaterThanOrEqual(layout.columnMin);
          if (layout.across < 8) expect(width / (layout.across + 1)).toBeLessThan(layout.columnMin);
        });

        it("the team screen's cards fill their row, each at least the readable width: no empty band beside them", () => {
          const { cards, cardWidth, cardRow } = layout.team;
          expect(cardWidth).toBeGreaterThanOrEqual(layout.cardMin);
          expect(cards * cardWidth + (cards - 1) * layout.team.gap).toBeCloseTo(cardRow, 5);
          expect((cards + 1) * layout.cardMin + cards * layout.team.gap).toBeGreaterThan(cardRow);
        });
      });
    }
  }

  it('the type grows with the screen: as on the tablet up to 800 dp on the short side, bigger on a TV read from 2 m', () => {
    expect(kdsLayout(1280, 800, 'standard').scale).toBe(1);
    expect(kdsLayout(1024, 600, 'standard').scale).toBe(1);
    expect(kdsLayout(800, 1280, 'standard').scale).toBe(1);
    expect(kdsLayout(1920, 1080, 'standard').scale).toBeGreaterThanOrEqual(1.3);
    expect(kdsLayout(2560, 1440, 'standard').scale).toBeGreaterThanOrEqual(1.5);
    expect(kdsLayout(1280, 800, 'large').scale).toBe(1.25);
  });

  it('more orders show on a wider screen, fewer at large text, and a tablet on its side still shows several', () => {
    expect(kdsLayout(1280, 800, 'standard').across).toBe(5);
    expect(kdsLayout(1280, 800, 'large').across).toBe(4);
    expect(kdsLayout(1920, 1080, 'standard').across).toBeGreaterThan(5);
    expect(kdsLayout(800, 1280, 'standard').across).toBeGreaterThanOrEqual(3);
  });

  it('a short screen draws its bars tighter, so an order column keeps room for a whole item', () => {
    expect(kdsLayout(1024, 600, 'standard').compact).toBe(true);
    expect(kdsLayout(1280, 800, 'standard').compact).toBe(false);
  });

  it("a narrow board names only the screen, so its name is never cut (a cook reads which view this is); a wider one says where too", () => {
    expect(kdsLayout(800, 1280, 'standard').place).toBe(false);
    expect(kdsLayout(1024, 600, 'large').place).toBe(false);
    for (const screen of KDS_SCREENS.filter((s) => s.width > s.height)) expect(kdsLayout(screen.width, screen.height, 'standard').place).toBe(true);
  });

  it('a board too narrow for the brand beside the name, counts, wait, clock and both buttons drops the brand, so the name is never cut', () => {
    expect(kdsLayout(1280, 800, 'standard').brand).toBe(true);
    expect(kdsLayout(1280, 800, 'large').brand).toBe(true);
    expect(kdsLayout(920, 800, 'large').brand).toBe(false);
    expect(kdsLayout(920, 800, 'standard').brand).toBe(false);
    expect(kdsLayout(800, 1280, 'standard').brand).toBe(false);
  });

  it('nothing measured yet: the tablet layout', () => {
    expect(kdsLayout(0, 0, 'standard')).toEqual(kdsLayout(1280, 800, 'standard'));
  });
});
