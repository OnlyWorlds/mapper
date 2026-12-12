import { describe, expect, it } from 'vitest';
import { placeLabels } from './labels';

const measure = (t: string) => t.length * 7;
const o = { w: 844, h: 390, max: 40, font: 12, gap: 8 };

describe('labels beside the page’s boxes over the map', () => {
  it('sit on the right when nothing is in the way', () => {
    const [l] = placeLabels([{ anchor: 'a', text: 'Treaty Council', sx: 415, sy: 200 }], measure, o);
    expect(l.side).toBe('right');
  });
  it('move to the point’s left when the right side would run under a box', () => {
    const card = [498, 8, 836, 382];
    const [l] = placeLabels([{ anchor: 'a', text: 'Treaty Council', sx: 415, sy: 200 }], measure, { ...o, avoid: [card] });
    expect(l.side).toBe('left');
    expect(l.rect[2]).toBeLessThanOrEqual(card[0]);
  });
  it('are left out when neither side is clear', () => {
    const out = placeLabels([{ anchor: 'a', text: 'Treaty Council', sx: 415, sy: 200 }], measure, { ...o, avoid: [[300, 8, 400, 382], [420, 8, 836, 382]] });
    expect(out).toEqual([]);
  });
});
