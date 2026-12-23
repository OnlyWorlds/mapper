import { describe, expect, it } from 'vitest';
import { build, GraphCache } from './scene';
import { readMap } from './kinds';
import { sliceFor } from './slice';
import { WorldStore } from './store';
import type { Row, ZoneItem } from './types';
import { TONES } from './tones';
import { kindOf, kindsOffered, RING, SWATCHES, withAlpha, zoneColour, zoneInk, zoneOpacity } from './zone-look';

const lum = (hex: string) => {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe('the look a person gave a region', () => {
  it('a colour is read as #rgb or #rrggbb, and nothing else a world may hold', () => {
    expect([zoneColour('#AbC'), zoneColour(' #C93A34 '), zoneColour('red'), zoneColour('#abcde'), zoneColour('url(x)'), zoneColour(7), zoneColour(null)]).toEqual(['#aabbcc', '#c93a34', null, null, null, null, null]);
  });
  it('an opacity is a number from 0 to 1', () => {
    expect([zoneOpacity(0.4), zoneOpacity(0), zoneOpacity(40), zoneOpacity(-1), zoneOpacity('0.4'), zoneOpacity(NaN)]).toEqual([0.4, 0, 1, 0, null, null]);
  });
  it('its own colour first, then its kind’s tone, then today’s; a border keeps its dash', () => {
    expect(zoneInk({ shape: 'polygon', tone: 'water', colour: '#c93a34', opacity: 0.5 })).toEqual({ colour: '#c93a34', dashed: false, fill: 0.5, told: true });
    expect(zoneInk({ shape: 'polygon', tone: 'water' })).toMatchObject({ colour: '#2f6fb5', fill: null });
    expect(zoneInk({ shape: 'polygon' })).toEqual({ colour: null, dashed: false, fill: null, told: false });
    expect(zoneInk({ shape: 'line', tone: 'border', colour: '#c93a34' })).toMatchObject({ dashed: true, colour: '#c93a34' });
  });
  it('an opacity a line holds changes nothing of how it is drawn', () => {
    expect(zoneInk({ shape: 'line', colour: '#c93a34', opacity: 0.1 })).toEqual(zoneInk({ shape: 'line', colour: '#c93a34' }));
  });
  it('an alpha is written as the canvas takes it', () => {
    expect([withAlpha('#c93a34', 0), withAlpha('#c93a34', 0.5), withAlpha('#c93a34', 1)]).toEqual(['#c93a3400', '#c93a3480', '#c93a34']);
  });
  it('eight swatches, each 3:1 or more on every ground a map is drawn on', () => {
    expect(SWATCHES).toHaveLength(8);
    const grounds = ['#f7f6f2', '#e6e3db', '#1a1c20', '#0f1012'].map(lum).concat([0.673]);
    for (const s of SWATCHES) for (const g of grounds) expect(ratio(lum(s.colour), g), s.name).toBeGreaterThanOrEqual(3);
  });
});

/** A colour in OKLab, where a distance is about how different two look. */
const oklab = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};

describe('the colours beside each other', () => {
  it('each swatch is told apart from the other seven and from every tone', () => {
    const others = [...SWATCHES.map((s) => ({ name: s.name, colour: s.colour })), ...TONES.map((t) => ({ name: `the ${t.tone} tone`, colour: t.look.colour }))];
    const apart = (a: string, b: string) => Math.hypot(...oklab(a).map((v, i) => v - oklab(b)[i]));
    for (const s of SWATCHES) for (const o of others) if (o.name !== s.name) expect(apart(s.colour, o.colour), `${s.name} and ${o.name}`).toBeGreaterThan(0.045);
  });
  it('the ring round a selected one stands at 3:1 or more on any ground, by its light band or its dark rim', () => {
    for (let ground = 0; ground <= 1; ground += 0.01) expect(Math.max(ratio(lum(RING.light), ground), ratio(lum(RING.dark), ground)), `luminance ${ground}`).toBeGreaterThanOrEqual(3);
  });
});

describe('the kinds the card offers', () => {
  const z = (supertype: unknown): Row => ({ id: String(Math.random()), supertype });
  it('those this world uses, the most used first and each once, then the words that have a tone', () => {
    const got = kindsOffered([z('Realm'), z('march'), z('Realm'), z('March'), z('March'), z('river'), z('polygon'), z(''), z(null)]);
    expect(got.slice(0, 4)).toEqual(['March', 'Realm', 'river', 'Stream']);
    expect(got).not.toContain('River');
    expect(got).toContain('Border');
  });
  it('a word that only names a shape is no kind', () => {
    expect([kindOf('line'), kindOf(' Realm '), kindOf(3)]).toEqual(['', 'Realm', '']);
  });
});

describe('every reader', () => {
  it('is given a region’s name, colour and opacity by the scene, a visitor with no key as well', () => {
    const store = new WorldStore();
    store.put('map', [{ type: 'map', id: 'm', name: 'M', width: 100, height: 100 }]);
    store.put('zone', [{ type: 'zone', id: 'z', name: 'Fen', shape: 'polygon', atlas_color: '#ABC', atlas_opacity: 0.3 }]);
    store.put('marker', [[1, 1], [9, 1], [9, 9]].map(([x, y], i) => ({ type: 'marker', id: `k${i}`, map: 'm', zone: 'z', x, y, order: i })));
    const slice = sliceFor(store, 'm', null, { markersComplete: true, zonesComplete: true });
    const scene = build({ slice, reading: readMap(store.get('m')!, store.ofType('map')), ground: null, rung: 'public', complete: true, pictureSize: null, versionOf: () => 1 }, new GraphCache());
    expect(scene.items.find((i): i is ZoneItem => i.kind === 'zone')).toMatchObject({ name: 'Fen', colour: '#aabbcc', opacity: 0.3 });
  });
});
