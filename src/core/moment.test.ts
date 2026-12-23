import { describe, expect, it } from 'vitest';
import { MOMENT_MS, stillHollow } from './moment';

const of = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe('the moment after a save', () => {
  it('fills the points one after the other, in their order', () => {
    const p = of(3);
    expect([0, 150, 300, 450].map((ms) => stillHollow(p, ms))).toEqual([p, ['p1', 'p2'], ['p2'], []]);
  });
  it('is over in under a second however many there are', () => {
    for (const n of [0, 1, 7, 400]) {
      expect(stillHollow(of(n), 0)).toHaveLength(n);
      expect(stillHollow(of(n), MOMENT_MS)).toEqual([]);
    }
    expect(MOMENT_MS).toBeLessThan(1000);
    const half = stillHollow(of(400), 425).length;
    expect(Math.abs(half - 200)).toBeLessThan(3);
  });
});
