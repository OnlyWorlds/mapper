import { describe, expect, it } from 'vitest';
import { elementMapOrder, KIND_WORDS, kindWordsNow, linesOnOpen, oneKind, partLine, placesUnknown, readMap, takesPins, type MapKind } from './kinds';
import type { Row } from './types';

const maps: Row[] = [
  { id: 'p', name: 'Pictured', width: 10, height: 10, image_url: 'https://media.example/a.webp' },
  { id: 'n', name: 'Plain', width: 10, height: 10 },
  { id: 'd', name: 'Plain deep', width: 10, height: 10, depth: 40 },
  { id: 'h', name: 'Unsafe', image_url: 'http://media.example/a.webp' },
  { id: 'l', name: 'Layout', x_layout: { method: 'force' } },
  { id: 'l3', name: 'Layout deep', depth: 900, x_layout: { method: 'force', settings: { ground: { map: 'p' } } } },
  { id: 'm', name: 'Layout margin', depth: 900, x_layout: { method: 'force', settings: { ground: { map: 'n' }, margin: 300 } } },
];

describe('the kinds of Map', () => {
  it('says what a part’s rows are in one line, and whether that names their one kind', () => {
    const r = Object.fromEntries(maps.map((m) => [m.id, readMap(m, maps)]));
    expect(oneKind([])).toBeNull();
    expect(oneKind([r.p])).toBe('picture');
    expect(oneKind([r.p, r.n])).toBeNull();
    expect(partLine('maps', [r.p, r.p])).toEqual({ line: 'Each map is drawn on a picture.', kindSaid: true });
    expect(partLine('maps', [r.n, r.d])).toEqual({ line: 'Each map is a plan, with no picture under it.', kindSaid: true });
    expect(partLine('maps', [r.p, r.n])).toEqual({ line: 'Maps drawn on a picture, and plans with none.', kindSaid: false });
    expect(partLine('maps', [])).toEqual({ line: 'Maps drawn on a picture, and plans with none.', kindSaid: false });
    expect(partLine('layouts', [r.l3, r.m])).toEqual({ line: 'Each is laid out in 3D from the world’s links.', kindSaid: true });
    expect(partLine('layouts', [r.l3])).toEqual({ line: 'Each is laid out in 3D from the world’s links.', kindSaid: true });
    expect(partLine('layouts', [r.l])).toEqual({ line: 'Each is laid out from the world’s links.', kindSaid: true });
    expect(partLine('layouts', [r.l, r.l3])).toEqual({ line: 'Each is laid out from the world’s links.', kindSaid: false });
  });
  it('reads where a Map stands (parent_map, an id or an expanded link) and its place beside its siblings (hierarchy, whole only)', () => {
    const rows: Row[] = [
      { id: 'a', name: 'A', parent_map: 'p', hierarchy: 2 },
      { id: 'b', name: 'B', parent_map: { id: 'p', name: 'Pictured' }, hierarchy: 1.5 },
      { id: 'c', name: 'C', parent_map: null, hierarchy: '3' },
      { id: 'd', name: 'D', hierarchy: -1 },
    ];
    expect(rows.map((m) => { const r = readMap(m, rows); return [r.parent, r.hierarchy]; })).toEqual([['p', 2], ['p', null], [null, null], [null, -1]]);
  });
  it('words each kind', () => {
    const w = Object.fromEntries(maps.map((m) => [m.id, readMap(m, maps).words]));
    expect(w).toEqual({ p: 'a picture', n: 'a plan', d: 'a plan', h: 'a plan', l: 'a layout', l3: 'a layout · 3D', m: 'a layout · 3D' });
  });
  it('draws a picture only from https', () => {
    const h = readMap(maps[3], maps);
    expect(h.picture).toBeNull();
    expect(h.pictureRefused).toBe(true);
  });
  it('reads the ground through layoutOf, and its place from the margin when there is one', () => {
    const l3 = readMap(maps[5], maps);
    expect(l3.ground).toBe('p');
    expect(l3.groundOffset).toEqual([0, 0]);
    expect(l3.marginRead).toBe(false);
    const m = readMap(maps[6], maps);
    expect(m.groundOffset).toEqual([300, 300]);
    expect(m.marginRead).toBe(true);
  });
  it('keeps a plain Map’s depth, to say it', () => {
    expect(readMap(maps[2], maps).depth).toBe(40);
  });
  const all: MapKind[] = ['picture', 'plan', 'layout', 'layout3d'];
  it('opens with its lines off, except a plan opened as a board', () => {
    expect(all.filter((k) => linesOnOpen(k, true))).toEqual(['plan']);
    expect(all.filter((k) => linesOnOpen(k, false))).toEqual([]);
  });
  it('takes Pins on a picture and a plan, never on a layout', () => {
    expect(all.filter(takesPins)).toEqual(['picture', 'plan']);
  });
  it('knows no place on a picture’s Map with no written size until the picture gives it one', () => {
    const none = { kind: 'picture', pictureRefused: false, width: null, height: null } as const;
    expect((['points', 'none', 'picture'] as const).map((f) => placesUnknown(none, f))).toEqual(['waits', 'waits', null]);
    expect(placesUnknown({ ...none, width: 900, height: 600 }, 'written')).toBeNull();
    expect(placesUnknown({ ...none, kind: 'plan' }, 'plan')).toBeNull();
  });
  it('knows none with one side written, nor on a picture it will not draw with no size written', () => {
    const half = { kind: 'picture', pictureRefused: false, width: 1800, height: null } as const;
    expect(placesUnknown(half, 'picture')).toBe('half');
    expect(placesUnknown({ ...half, width: 0, height: 600 }, 'picture')).toBe('half');
    const http = { kind: 'plan', pictureRefused: true, width: null, height: null } as const;
    expect(placesUnknown(http, 'plan')).toBe('refused');
    expect(placesUnknown({ ...http, width: 900, height: 600 }, 'written')).toBeNull();
  });
  it('orders an element’s Maps: picture, plan, layout; then most Pins; then name', () => {
    const r = maps.map((m) => readMap(m, maps));
    const counts: Record<string, number> = { n: 3, d: 5 };
    const order = elementMapOrder(r, (id) => counts[id] ?? null).map((m) => m.id);
    expect(order).toEqual(['p', 'd', 'n', 'h', 'l', 'l3', 'm']);
  });
});

describe('a 3D layout’s subtitle follows Flat and 3D', () => {
  it('says 3D while drawn in 3D, flat while drawn flat; other kinds never change', () => {
    expect(kindWordsNow(KIND_WORDS.layout3d, true)).toBe('a layout · 3D');
    expect(kindWordsNow(KIND_WORDS.layout3d, false)).toBe('a layout · flat');
    expect(kindWordsNow(KIND_WORDS.plan, false)).toBe('a plan');
  });
});
