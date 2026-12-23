// The flat surface's order: every name drawn before every Pin, so a name never hides a Pin. Read from a
// canvas context that records its calls (no browser here).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Placed } from '../core/labels';
import { zoneItem, type Scene } from '../core/scene';
import type { PinItem } from '../core/types';
import { MAP_SIGN, PIN_R, Renderer, type Theme, type ViewPass } from './render';

const THEME: Theme = { mode: 'light', bg: '#eee', frame: '#fff', zone: '#555', zoneFill: 'rgba(0,0,0,0.07)', road: '#765', line: 'rgba(0,0,0,0.27)', pinRing: '#fff', pinNone: '#888', label: '#111', halo: '#fffd', accent: '#c2410c', hover: '#0e7490', font: 'sans-serif' };

/** A context that records what it is asked to draw, in order: a word's text, a circle's radius. */
function recording() {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string | symbol, unknown>, {
    get(target, k) {
      if (k in target) return target[k];
      if (k === 'measureText') return (t: string) => ({ width: t.length * 6 });
      return (...a: unknown[]) => {
        if (k === 'fillText') calls.push(`text ${a[0]}`);
        else if (k === 'arc') calls.push(`arc ${a[2]}`);
        else if (k === 'translate') calls.push(`translate ${a[0]} ${a[1]}`);
        else if ((k === 'fill' || k === 'stroke') && (a[0] as { d?: string } | undefined)?.d) calls.push(`${k} icon`);
      };
    },
    set(target, k, v) {
      target[k] = v;
      return true;
    },
  });
  return { calls, canvas: { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement };
}

const pin = (id: string, x: number, y: number): PinItem => ({ id: `pin:${id}`, kind: 'pin', pin: id, element: `el-${id}`, elementType: 'character', source: 'map', offset: [0, 0], style: 'pin:none', x, y, z: 0 });

function scene(pins: PinItem[]): Scene {
  return { mapId: 'map', frame: { w: 1000, h: 1000, from: 'written' }, items: pins, byId: new Map(pins.map((p) => [p.id, p])), byElement: new Map(), grid: null, out: null, complete: true, counts: { pins: pins.length, zones: 0, elements: pins.length, lines: 0, labels: 0 }, zMax: null, ms: 0 } as unknown as Scene;
}

function pass(over: Partial<ViewPass>): ViewPass {
  return { camera: { cx: 500, cy: 500, s: 1 }, view: { w: 1000, h: 1000 }, dpr: 1, selection: new Set(), hover: null, marked: new Set(), hidden: new Set(), labels: [], pictures: new Map(), theme: THEME, ...over };
}

describe('the flat surface draws every name under every Pin', () => {
  beforeAll(() => {
    vi.stubGlobal('Path2D', class { constructor(readonly d?: string) {} moveTo() {} lineTo() {} closePath() {} });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('names over neighbouring Pins, the selected one red: every dot after every name, the selection ring too', () => {
    // Three Pins close together at the board's fit: each name runs over its neighbours' dots.
    const pins = [pin('a', 500, 500), pin('b', 520, 500), pin('c', 540, 500)];
    const labels: Placed[] = pins.map((p) => ({ anchor: p.id, text: `Name of ${p.pin}`, side: 'right', dy: 0, gap: 8, rect: [0, 0, 0, 0] }));
    const { calls, canvas } = recording();
    const r = new Renderer(canvas);
    r.setScene(scene(pins));
    r.draw(pass({ labels, selection: new Set(['pin:a']), hover: 'pin:c', sketches: [{ id: 'sk', name: 'A sketch', x: 560, y: 500 }] }));
    const lastText = calls.map((c) => c.startsWith('text ')).lastIndexOf(true);
    const firstDot = calls.indexOf(`arc ${PIN_R}`);
    expect(calls.filter((c) => c.startsWith('text '))).toEqual(['text A sketch', 'text Name of a', 'text Name of b', 'text Name of c']);
    expect(calls.filter((c) => c === `arc ${PIN_R}`)).toHaveLength(3);
    expect(firstDot).toBeGreaterThan(lastText);
    // The selection's ring and the hover's ring are drawn over every name too.
    expect(calls.lastIndexOf('arc 7.5')).toBeGreaterThan(lastText);
    expect(calls.indexOf('arc 7.5')).toBeGreaterThan(lastText);
  });

  it('a place that has a map of its own has the Map icon at its top right, under every dot; its dot stays a dot, and a Pin with none has no icon', () => {
    const { calls, canvas } = recording();
    const r = new Renderer(canvas);
    r.setScene(scene([pin('a', 500, 500), { ...pin('b', 520, 500), opens: ['map-b'] }]));
    r.draw(pass({}));
    // The icon's box is moved to its bottom left corner, then drawn once: its halo, then itself.
    expect(calls.filter((c) => /^(translate|fill icon|stroke icon)/.test(c))).toEqual([`translate ${520 + MAP_SIGN.x - 6} ${500 + MAP_SIGN.y + 6}`, 'stroke icon', 'fill icon']);
    expect(calls.indexOf('fill icon')).toBeLessThan(calls.indexOf(`arc ${PIN_R}`));
    expect(calls.filter((c) => c === `arc ${PIN_R}`)).toHaveLength(2);
  });

  it('a Pin being saved, drawn hollow, is over every name as well', () => {
    const pins = [pin('a', 500, 500), pin('b', 520, 500)];
    const labels: Placed[] = pins.map((p) => ({ anchor: p.id, text: p.pin, side: 'right', dy: 0, gap: 8, rect: [0, 0, 0, 0] }));
    const { calls, canvas } = recording();
    const r = new Renderer(canvas);
    r.setScene(scene(pins));
    r.draw(pass({ labels, saving: new Set(['pin:b']) }));
    const lastText = calls.map((c) => c.startsWith('text ')).lastIndexOf(true);
    expect(calls.filter((c) => c === `arc ${PIN_R}`)).toHaveLength(2);
    expect(calls.indexOf(`arc ${PIN_R}`)).toBeGreaterThan(lastText);
  });

  it('a region whose points moved is drawn where they are now, also when their number is the same', () => {
    const drawn: string[][] = [];
    vi.stubGlobal('Path2D', class { at: string[] = []; constructor() { drawn.push(this.at); } moveTo(x: number, y: number) { this.at.push(`${x},${y}`); } lineTo(x: number, y: number) { this.at.push(`${x},${y}`); } closePath() {} });
    const zone = (points: [number, number][]): Scene => {
      const z = zoneItem({ zone: 'z', map: 'map', shape: 'polygon', points: points.map(([x, y]) => [x, y, 0]) }, [0, 0]);
      return { ...scene([]), items: [z], byId: new Map([[z.id, z]]) };
    };
    const r = new Renderer(recording().canvas);
    const made = (points: [number, number][]) => {
      drawn.length = 0;
      r.setScene(zone(points));
      return drawn.filter((d) => d.length).map((d) => d.join(' '));
    };
    expect(made([[0, 0], [9, 0], [9, 9]])).toEqual(['0,0 9,0 9,9']);
    expect(made([[0, 0], [9, 0], [9, 9]])).toEqual([]);
    expect(made([[0, 0], [5, 0], [9, 9]])).toEqual(['0,0 5,0 9,9']);
  });
});
