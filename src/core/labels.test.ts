import { describe, expect, it } from 'vitest';
import { locationsFirst, placeLabels } from './labels';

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
  it('are left out when no side is clear', () => {
    const out = placeLabels([{ anchor: 'a', text: 'Treaty Council', sx: 415, sy: 200 }], measure, { ...o, avoid: [[300, 8, 400, 382], [420, 8, 836, 382]] });
    expect(out).toEqual([]);
  });
});

describe('labels beside other points', () => {
  const a = { anchor: 'a', text: 'Treaty Council', sx: 415, sy: 200 };
  const own = { anchor: 'a', sx: 415, sy: 200, r: 4.5 };
  it('stay on the right over their own point alone', () => {
    const [l] = placeLabels([a], measure, { ...o, dots: [own] });
    expect(l.side).toBe('right');
    expect(l.dy).toBe(0);
  });
  it('never run over another point: right, then left, then above, then below', () => {
    const right = { anchor: 'r', sx: 470, sy: 200, r: 4.5 };
    const left = { anchor: 'l', sx: 360, sy: 202, r: 4.5 };
    const above = { anchor: 'u', sx: 430, sy: 184, r: 4.5 };
    expect(placeLabels([a], measure, { ...o, dots: [own, right] })[0].side).toBe('left');
    expect(placeLabels([a], measure, { ...o, dots: [own, right, left] })[0].side).toBe('above');
    const [l] = placeLabels([a], measure, { ...o, dots: [own, right, left, above] });
    expect(l.side).toBe('below');
    expect(l.dy).toBeGreaterThan(0);
    expect(l.rect[1]).toBeGreaterThan(own.sy + own.r);
  });
  it('are left out when every side runs over another point, on a map with room for every name', () => {
    const ring = [own, { anchor: 'r', sx: 470, sy: 200, r: 4.5 }, { anchor: 'l', sx: 360, sy: 202, r: 4.5 }, { anchor: 'u', sx: 430, sy: 184, r: 4.5 }, { anchor: 'd', sx: 400, sy: 216, r: 4.5 }];
    const free = { anchor: 'f', text: 'Far', sx: 100, sy: 50 };
    expect(placeLabels([free, a], measure, { ...o, max: 38, dots: [...ring, { anchor: 'f', sx: 100, sy: 50, r: 4.5 }] }).map((l) => l.anchor)).toEqual(['f']);
  });
  it('a dozen Pins in a cluster: no name over another point', () => {
    const cands = [];
    const dots = [];
    for (let k = 0; k < 12; k++) {
      const sx = 400 + (k % 4) * 14;
      const sy = 180 + Math.floor(k / 4) * 12;
      cands.push({ anchor: `c${k}`, text: `Place ${k}`, sx, sy });
      dots.push({ anchor: `c${k}`, sx, sy, r: 4.5 });
    }
    const out = placeLabels(cands, measure, { ...o, max: 38, dots });
    const over = (rect: readonly number[], d: { sx: number; sy: number; r: number }) =>
      Math.hypot(Math.max(rect[0], Math.min(d.sx, rect[2])) - d.sx, Math.max(rect[1], Math.min(d.sy, rect[3])) - d.sy) < d.r + 1;
    expect(out.length).toBeGreaterThan(0);
    for (const l of out) expect(dots.filter((d) => d.anchor !== l.anchor && over(l.rect, d))).toEqual([]);
  });
  it('a map too crowded for any clear name still shows half its names, the highest ranked, beside them', () => {
    // A lattice 10 px apart over the whole view: every side of every name runs over a point or off the view.
    const cands = [];
    const dots = [];
    for (let i = 0; i * 10 + 5 <= o.w; i++)
      for (let j = 0; j * 10 + 5 <= o.h; j++) {
        const id = `p${i}-${j}`;
        cands.push({ anchor: id, text: 'Al', sx: 5 + i * 10, sy: 5 + j * 10 });
        dots.push({ anchor: id, sx: 5 + i * 10, sy: 5 + j * 10, r: 4.5 });
      }
    expect(placeLabels(cands, measure, { ...o, max: 10, dots: dots.slice(0, 0) })).toHaveLength(10);
    const out = placeLabels(cands, measure, { ...o, max: 10, dots });
    expect(out).toHaveLength(5);
    expect(out[0].anchor).toBe('p0-1');
    expect(out[0].side).toBe('right');
    // A marked point stays clear even of that fill: p0-1's right would run over p1-1, marked.
    const firm = dots.map((d) => (d.anchor === 'p1-1' ? { ...d, firm: true } : d));
    const kept = placeLabels(cands, measure, { ...o, max: 10, dots: firm });
    expect(kept).toHaveLength(5);
    const p01 = kept.find((l) => l.anchor === 'p0-1');
    expect(p01?.side ?? 'none').not.toBe('right');
  });
  it('a pressed point blocked on its right by a point alone takes its left', () => {
    const right = { anchor: 'r', sx: 470, sy: 200, r: 4.5 };
    const [l] = placeLabels([a], measure, { ...o, dots: [own, right], keep: new Set(['a']) });
    expect(l.side).toBe('left');
  });
  it('a pressed point keeps its name where every side runs over another point, beside it first', () => {
    const ring = [own, { anchor: 'r', sx: 470, sy: 200, r: 4.5 }, { anchor: 'l', sx: 360, sy: 202, r: 4.5 }, { anchor: 'u', sx: 430, sy: 184, r: 4.5 }, { anchor: 'd', sx: 400, sy: 216, r: 4.5 }];
    const [l] = placeLabels([a], measure, { ...o, dots: ring, keep: new Set(['a']) });
    expect(l.side).toBe('right');
    // Still never under a box or another name.
    expect(placeLabels([a], measure, { ...o, dots: ring, keep: new Set(['a']), avoid: [[0, 0, 844, 390]] })).toEqual([]);
  });
  it('clear a point by its rim, not its centre', () => {
    // The right box's foot is at 208: a dot 5 px under it reaches in by its rim (4.5 and a pixel), 6 px under it does not.
    const close = { anchor: 'c', sx: 500, sy: 213, r: 4.5 };
    expect(placeLabels([a], measure, { ...o, dots: [own, close] })[0].side).not.toBe('right');
    const far = { ...close, sy: 214 };
    expect(placeLabels([a], measure, { ...o, dots: [own, far] })[0].side).toBe('right');
  });
});

describe('a Location first in a tight cluster', () => {
  const c = (anchor: string, sx: number, sy: number, location: boolean) => ({ anchor, text: anchor, sx, sy, location });
  const isLoc = (x: { location: boolean }) => x.location;
  it('moves a Location ahead of a higher ranked Pin standing by it, and no further', () => {
    const order = [c('elders', 100, 100, false), c('far', 400, 300, false), c('town', 110, 105, true)];
    expect(locationsFirst(order, isLoc, 18, 38).map((x) => x.anchor)).toEqual(['far', 'town', 'elders']);
  });
  it('leaves the order alone where the Location stands apart', () => {
    const order = [c('elders', 100, 100, false), c('town', 140, 100, true)];
    expect(locationsFirst(order, isLoc, 18, 38).map((x) => x.anchor)).toEqual(['elders', 'town']);
  });
  it('keeps a top name in place beside a Location ranked further down than a view shows', () => {
    const order = [c('elders', 100, 100, false), ...Array.from({ length: 99 }, (_, k) => c(`p${k}`, 300 + k, 300, false)), c('town', 110, 105, true)];
    expect(locationsFirst(order, isLoc, 18, 38)[0].anchor).toBe('elders');
    expect(locationsFirst(order, isLoc, 18, 100)[0].anchor).toBe('p0');
  });
  it('leaves a Location already ahead where it is', () => {
    const order = [c('town', 110, 105, true), c('elders', 100, 100, false)];
    expect(locationsFirst(order, isLoc, 18, 38).map((x) => x.anchor)).toEqual(['town', 'elders']);
  });
  it("places the Location's name in the cluster, where its neighbour's took the only clear side before", () => {
    const order = [c('Elders', 100, 100, false), c('Town', 110, 104, true)];
    const dots = order.map((x) => ({ anchor: x.anchor, sx: x.sx, sy: x.sy, r: 4.5 }));
    const opts = { w: 844, h: 390, max: 38, font: 12, gap: 8, dots };
    expect(placeLabels(order, measure, opts).map((l) => l.anchor)).toContain('Elders');
    expect(placeLabels(locationsFirst(order, isLoc, 18, 38), measure, opts)[0].anchor).toBe('Town');
  });
});
