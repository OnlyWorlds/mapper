// The flat surface: a 2D canvas that draws the scene list and then the view pass, nothing else.
// Zones are one cached Path2D each in the Map's frame, drawn under one transform; link lines are
// one Path2D; Pins are batched by style in screen space so they keep their size at every zoom.
// `devicePixelRatio` is honoured, and the canvas draws again on `contextrestored`.
import { GROUP_COLORS, type ElementGroup } from '@onlyworlds/sdk';
import { toScreen, type Camera, type View } from '../core/camera';
import type { Placed } from '../core/labels';
import type { Scene } from '../core/scene';
import type { Item, ItemKind, PinItem, ZoneItem } from '../core/types';
import { levelFor, type Picture } from './picture';
import { TYPE_ICON_PATHS } from './type-icons';
import { FILL_AS_USUAL, RING, withAlpha, zoneInk } from '../core/zone-look';
import { samePoints, type ZoneName } from '../core/zone-names';
import { drawOverlay, type Overlay } from './outline-overlay';

export interface Theme {
  mode: 'light' | 'dark';
  bg: string;
  frame: string;
  zone: string;
  road: string;
  line: string;
  pinRing: string;
  pinNone: string;
  label: string;
  halo: string;
  accent: string;
  hover: string;
  font: string;
}

export function readTheme(el: Element): Theme {
  const cs = getComputedStyle(el);
  const v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d;
  const dark = v('--scheme', 'light') === 'dark';
  return {
    mode: dark ? 'dark' : 'light',
    bg: v('--map-bg', '#eceae4'),
    frame: v('--map-frame', '#f7f6f2'),
    zone: v('--zone', '#5b6b7a'),
    road: v('--road', '#7a6a55'),
    line: v('--link', 'rgba(60,70,90,0.45)'),
    pinRing: v('--pin-ring', '#ffffff'),
    pinNone: v('--pin-none', '#8a8a8a'),
    label: v('--label', '#1d1f24'),
    halo: v('--halo', 'rgba(255,255,255,0.85)'),
    accent: v('--accent', '#c2410c'),
    hover: v('--hover', '#0e7490'),
    font: v('--font', 'system-ui, sans-serif'),
  };
}

export interface ViewPass {
  camera: Camera;
  view: View;
  dpr: number;
  selection: ReadonlySet<string>;
  hover: string | null;
  /** What a finger has lifted, a Pin's id or `sketch:<id>`: ringed wider than a finger. */
  lifted?: string | null;
  /** The element view's mark: these items are ringed. */
  marked: ReadonlySet<string>;
  hidden: ReadonlySet<ItemKind>;
  labels: readonly Placed[];
  pictures: ReadonlyMap<string, Picture>;
  theme: Theme;
  /** Pin items being saved on a board: drawn hollow (a ring in their colour) until the write answers. */
  saving?: ReadonlySet<string>;
  /** Pin items drawn somewhere else for now (a Pin being dragged), in the Map's frame. */
  moved?: ReadonlyMap<string, readonly [number, number]>;
  /** A board's sketches, in the Map's frame: a dashed rim, no fill, the name beside it (never the saving look). */
  sketches?: readonly { id: string; name: string; x: number; y: number }[];
  /** The sketch selected, ringed as a selected Pin is. */
  sketchSelected?: string | null;
  /** Pin and Zone items that have just begun, while the map's play stays at their date: a light ring round each. */
  lit?: ReadonlySet<string>;
  /** Zone items being saved on a board: drawn hollow, their edge alone, until the write answers. */
  savingZones?: ReadonlySet<string>;
  /** The names of regions and lines, placed when the camera last rested. */
  names?: readonly ZoneName[];
  /** A Zone item left out, because `overlay` draws it as it is being changed. */
  without?: string | null;
  /** A region or a line being drawn, named or changed: over everything else. */
  overlay?: Overlay | null;
  /** Links being written, in the Map's frame: drawn hollow between their two Pins until they land. */
  pending?: readonly { ax: number; ay: number; bx: number; by: number }[];
}

export const PIN_R = 4.5;
/**
 * The sign of a place that has a map of its own: the standard's icon for a Map, hung at the top right of
 * its Pin, above where its name starts. Its middle from the Pin's, and its side, in CSS pixels.
 */
export const MAP_SIGN = { x: 9, y: -13, side: 12 };
/** The rings drawn over the Pins, radius and line width, and the reach of each (what a name keeps clear of). */
const MARK_RING = { r: 11, w: 2 };
const SELECT_RING = { r: 7.5, w: 2.5 };
export const LIFT_RING = { r: 26, w: 3 };
/**
 * The ring round what has just begun: light, as the Pin's own is and wider, in a rim of the accent, so that one of
 * the two shows on any ground. A Pin's two radii, and the two widths of a line's edge. A region has a light band
 * alone, inside its edge: beside its own colour it shows on any ground, and two that touch never lie on each other.
 */
const LIT = { r: 10, rim: 11.75, edge: 9, edgeRim: 12.5, inside: 5 };
const SKETCH_RIM = { r: PIN_R + 1, w: 1.5 };
const SKETCH_SELECTED_RING = { r: 8.5, w: 2.5 };
const reach = (ring: { r: number; w: number }) => ring.r + ring.w / 2;
export const MARK_RING_R = reach(MARK_RING);
export const LIT_R = LIT.rim;
export const SELECT_RING_R = reach(SELECT_RING);
export const SKETCH_R = reach(SKETCH_RIM);
export const SKETCH_SELECTED_R = reach(SKETCH_SELECTED_RING);
const NONE: ReadonlySet<string> = new Set();
const NO_MOVES: ReadonlyMap<string, readonly [number, number]> = new Map();

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  private scene: Scene | null = null;
  private zonePaths = new Map<string, { path: Path2D; points: ZoneItem['points']; shape: ZoneItem['shape'] }>();
  private polys: ZoneItem[] = [];
  private roads: ZoneItem[] = [];
  private linesPath: Path2D | null = null;
  private pinsByStyle = new Map<string, PinItem[]>();
  /** The Pins of places that have a map of their own. */
  private places: PinItem[] = [];
  /** Made at the first place drawn, so a browser without paths still opens a map that has none. */
  private mapSign: Path2D | null = null;
  /** Draw calls made, and the last one's duration. */
  draws = 0;
  lastDrawMs = 0;
  /** Whether the last draw put a picture's copy on the canvas. */
  drewPicture = false;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('This browser cannot draw on a canvas.');
    this.ctx = ctx;
  }

  /** A new list: the cached paths are made again from it (never when the camera moves). */
  setScene(scene: Scene): void {
    this.scene = scene;
    const keep = new Map<string, { path: Path2D; points: ZoneItem['points']; shape: ZoneItem['shape'] }>();
    this.polys = [];
    this.roads = [];
    const lines = new Path2D();
    let anyLine = false;
    this.pinsByStyle.clear();
    this.places = [];
    for (const it of scene.items) {
      if (it.kind === 'zone') {
        let p = this.zonePaths.get(it.id);
        // The same points and the same shape: an outline changed keeps no path, whatever its number of points.
        if (!p || p.shape !== it.shape || !samePoints(p.points, it.points)) {
          const path = new Path2D();
          it.points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
          if (it.shape === 'polygon') path.closePath();
          p = { path, points: it.points, shape: it.shape };
        }
        keep.set(it.id, p);
        (it.shape === 'polygon' ? this.polys : this.roads).push(it);
      } else if (it.kind === 'line') {
        lines.moveTo(it.ax, it.ay);
        lines.lineTo(it.bx, it.by);
        anyLine = true;
      } else if (it.kind === 'pin') {
        if (it.opens) this.places.push(it);
        const l = this.pinsByStyle.get(it.style);
        if (l) l.push(it);
        else this.pinsByStyle.set(it.style, [it]);
      }
    }
    this.zonePaths = keep;
    this.linesPath = anyLine ? lines : null;
  }

  resize(view: View, dpr: number): void {
    const w = Math.max(1, Math.round(view.w * dpr));
    const h = Math.max(1, Math.round(view.h * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  private pathOf(z: ZoneItem): Path2D | undefined {
    return this.zonePaths.get(z.id)?.path;
  }

  draw(v: ViewPass): void {
    const t0 = performance.now();
    const { ctx } = this;
    const { camera: c, view, dpr, theme } = v;
    this.draws++;
    this.drewPicture = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const scene = this.scene;
    if (!scene) {
      this.lastDrawMs = performance.now() - t0;
      return;
    }
    const screen = (x: number, y: number) => toScreen(c, view, x, y);
    // The frame, then the pictures, in screen space.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [fx0, fy0] = screen(0, scene.frame.h);
    ctx.fillStyle = theme.frame;
    ctx.fillRect(fx0, fy0, scene.frame.w * c.s, scene.frame.h * c.s);
    // The copies are at most twice the screen's pixels, so plain smoothing is enough; only the
    // part of the copy on screen is drawn.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
    for (const it of scene.items) {
      if (it.kind !== 'picture' || v.hidden.has('picture')) continue;
      const pic = v.pictures.get(it.url);
      if (!pic) continue;
      const [x, y, w, h] = it.rect;
      const lvl = levelFor(pic.levels, w * c.s * dpr);
      if (!lvl) continue;
      const [dx, dy] = screen(x, y + h);
      const dw = w * c.s;
      const dh = h * c.s;
      const vx0 = Math.max(dx, 0);
      const vy0 = Math.max(dy, 0);
      const vx1 = Math.min(dx + dw, view.w);
      const vy1 = Math.min(dy + dh, view.h);
      if (vx1 <= vx0 || vy1 <= vy0) continue;
      const kx = lvl.w / dw;
      const ky = lvl.h / dh;
      ctx.drawImage(lvl.bitmap, (vx0 - dx) * kx, (vy0 - dy) * ky, (vx1 - vx0) * kx, (vy1 - vy0) * ky, vx0, vy0, vx1 - vx0, vy1 - vy0);
      this.drewPicture = true;
    }
    // The vectors, in the Map's frame under one transform (y up).
    const s = c.s * dpr;
    ctx.setTransform(s, 0, 0, -s, dpr * (view.w / 2 - c.cx * c.s), dpr * (view.h / 2 + c.cy * c.s));
    const px = 1 / c.s;
    const savingZones = v.savingZones ?? NONE;
    const lit = v.lit ?? NONE;
    if (!v.hidden.has('zone')) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // Each Zone in the colour a person gave it, else its tone (`tones.ts`: water, road, forest, a border
      // dashed), else today's colour: an area in the zone grey-blue, a line in the road brown.
      // One not in the world yet is hollow, as a Pin being saved is: no fill, and an edge with nothing in it.
      const hollow = (p: Path2D, colour: string) => {
        ctx.setLineDash([]);
        ctx.strokeStyle = colour;
        ctx.lineWidth = 6 * px;
        ctx.stroke(p);
        ctx.strokeStyle = theme.frame;
        ctx.lineWidth = 2.5 * px;
        ctx.stroke(p);
      };
      for (const z of this.polys) {
        const p = this.pathOf(z);
        if (!p || z.id === v.without) continue;
        const ink = zoneInk(z);
        const colour = ink.colour ?? theme.zone;
        ctx.fillStyle = withAlpha(colour, ink.fill ?? FILL_AS_USUAL);
        ctx.strokeStyle = colour;
        ctx.lineWidth = (ink.told ? 1.75 : 1.25) * px;
        ctx.setLineDash(ink.dashed ? [6 * px, 4 * px] : []);
        if (savingZones.has(z.id)) hollow(p, colour);
        else {
          ctx.fill(p);
          ctx.stroke(p);
        }
      }
      for (const z of this.roads) {
        const p = this.pathOf(z);
        if (!p || z.id === v.without) continue;
        const ink = zoneInk(z);
        ctx.strokeStyle = ink.colour ?? theme.road;
        ctx.lineWidth = (ink.told ? 2 : 1.5) * px;
        ctx.setLineDash(ink.dashed ? [6 * px, 4 * px] : []);
        if (savingZones.has(z.id)) hollow(p, ink.colour ?? theme.road);
        else ctx.stroke(p);
      }
      ctx.setLineDash([]);
      // What has just begun, over the fills, which would dull it: a region its band, a line its rim and its band,
      // then each its own edge again.
      const begun = lit.size ? [...this.polys, ...this.roads].filter((z) => lit.has(z.id) && !savingZones.has(z.id)) : [];
      const edges = (of: readonly ZoneItem[], width: number, colour: (z: ZoneItem) => string, dash: (z: ZoneItem) => number[] = () => []) => {
        for (const z of of) {
          ctx.setLineDash(dash(z));
          ctx.strokeStyle = colour(z);
          ctx.lineWidth = width * px;
          ctx.stroke(this.pathOf(z)!);
        }
      };
      ctx.setLineDash([]);
      for (const z of begun) if (z.shape !== 'line') {
        ctx.save();
        ctx.clip(this.pathOf(z)!);
        ctx.strokeStyle = RING.light;
        ctx.lineWidth = 2 * LIT.inside * px;
        ctx.stroke(this.pathOf(z)!);
        ctx.restore();
      }
      const lines = begun.filter((z) => z.shape === 'line');
      edges(lines, LIT.edgeRim, () => theme.accent);
      edges(lines, LIT.edge, () => RING.light);
      edges(begun, 2.25, (z) => zoneInk(z).colour ?? (z.shape === 'line' ? theme.road : theme.zone), (z) => (zoneInk(z).dashed ? [6 * px, 4 * px] : []));
      ctx.setLineDash([]);
    }
    if (this.linesPath && !v.hidden.has('line')) {
      if (this.drewPicture) {
        // Over a picture, a line needs a halo to read on dark and light ground alike.
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 2.6 * px;
        ctx.stroke(this.linesPath);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = 1.1 * px;
      } else {
        ctx.strokeStyle = theme.line;
        ctx.lineWidth = 1 * px;
      }
      ctx.stroke(this.linesPath);
    }
    // The view pass's strokes over the vectors: hover and selection on zones and lines.
    const emph = (id: string, color: string, width: number) => {
      const it = scene.byId.get(id);
      if (!it || v.hidden.has(it.kind) || id === v.without) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width * px;
      if (it.kind === 'zone') {
        const p = this.pathOf(it);
        if (!p) return;
        ctx.stroke(p);
      } else if (it.kind === 'line') {
        ctx.beginPath();
        ctx.moveTo(it.ax, it.ay);
        ctx.lineTo(it.bx, it.by);
        ctx.stroke();
      }
    };
    // A selected region or line in its own colour, with a ring round it: a colour chosen on its card is seen.
    const ringed = (id: string) => {
      const it = scene.byId.get(id);
      const p = it?.kind === 'zone' && !v.hidden.has('zone') && id !== v.without ? this.pathOf(it) : undefined;
      if (!p || it?.kind !== 'zone') return;
      const ink = zoneInk(it);
      const colour = ink.colour ?? (it.shape === 'line' ? theme.road : theme.zone);
      const saving = savingZones.has(id);
      const own = saving ? 6 : 2.5;
      const line = (width: number, c: string, dash: number[] = []) => {
        ctx.setLineDash(dash);
        ctx.strokeStyle = c;
        ctx.lineWidth = width * px;
        ctx.stroke(p);
      };
      // Round a region, not in it: inside its edge lies its own ground.
      ctx.save();
      if (it.shape === 'polygon') {
        const outside = new Path2D();
        const far = 1e7;
        outside.rect(-far, -far, 2 * far, 2 * far);
        outside.addPath(p);
        ctx.clip(outside, 'evenodd');
      }
      line(own + 7, RING.dark);
      line(own + 4, RING.light);
      ctx.restore();
      line(own, colour, ink.dashed && !saving ? [6 * px, 4 * px] : []);
      // One not in the world yet stays hollow inside its ring.
      if (saving) line(2.5, theme.frame);
      ctx.setLineDash([]);
    };
    for (const id of v.selection) {
      if (scene.byId.get(id)?.kind === 'zone') ringed(id);
      else emph(id, theme.accent, 3);
    }
    if (v.hover && !v.selection.has(v.hover)) emph(v.hover, theme.hover, 2.5);

    // In screen space from here. Every word is drawn first and every Pin over it, the selected one
    // included, so a name never hides a Pin (which names are shown is the placer's call). A Pin being
    // dragged is drawn, and named, where the pointer has it.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const saving = v.saving ?? NONE;
    const moved = v.moved ?? NO_MOVES;
    const at = (p: PinItem) => {
      const m = moved.get(p.id);
      return m ? screen(m[0], m[1]) : screen(p.x, p.y);
    };
    // The names of regions and lines, under every other word: slanted, so none is read as a Pin's.
    if (v.names?.length && !v.hidden.has('zone')) {
      ctx.font = `italic 12px ${theme.font}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      for (const n of v.names) {
        if (n.anchor === v.without) continue;
        const [sx, sy] = screen(n.x, n.y);
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = 3;
        ctx.strokeText(n.text, sx, sy);
        // A name keeps its ink when its region is selected: the ring says that.
        ctx.fillStyle = v.hover === n.anchor && !v.selection.has(n.anchor) ? theme.accent : theme.label;
        ctx.fillText(n.text, sx, sy);
      }
    }
    // A board's lines say their first link, at the end that phrase reads from, a quarter of the way along.
    if (!v.hidden.has('line')) {
      ctx.font = `11px ${theme.font}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      for (const it of scene.items) {
        if (it.kind !== 'line' || !it.phrase) continue;
        const [ax, ay] = screen(it.ax, it.ay);
        const [bx, by] = screen(it.bx, it.by);
        if (Math.hypot(bx - ax, by - ay) < 60) continue;
        const [fx, fy, tx, ty] = it.phrase.at === 'a' ? [ax, ay, bx, by] : [bx, by, ax, ay];
        const px0 = fx + (tx - fx) * 0.3;
        const py0 = fy + (ty - fy) * 0.3;
        if (px0 < -40 || py0 < -20 || px0 > view.w + 40 || py0 > view.h + 20) continue;
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = 3;
        ctx.strokeText(it.phrase.text, px0, py0);
        ctx.fillStyle = theme.label;
        ctx.fillText(it.phrase.text, px0, py0);
      }
    }
    // Links being written: hollow, as a Pin being saved is (dashed is a sketch's alone), under the Pins they join.
    if (v.pending?.length && !v.hidden.has('line')) {
      for (const l of v.pending) {
        const [ax, ay] = screen(l.ax, l.ay);
        const [bx, by] = screen(l.bx, l.by);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.strokeStyle = theme.frame;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    // Sketches' names, beside their rims (the rims are drawn with the Pins, below).
    const sketchOn = (k: { x: number; y: number }) => {
      const [sx, sy] = screen(k.x, k.y);
      return sx < -200 || sy < -20 || sx > view.w + 20 || sy > view.h + 20 ? null : [sx, sy];
    };
    if (v.sketches?.length) {
      ctx.font = `12px ${theme.font}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.lineJoin = 'round';
      for (const k of v.sketches) {
        const on = sketchOn(k);
        if (!on) continue;
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = 3;
        ctx.strokeText(k.name, on[0] + 10, on[1]);
        ctx.fillStyle = v.sketchSelected === k.id ? theme.accent : theme.label;
        ctx.fillText(k.name, on[0] + 10, on[1]);
      }
    }
    // Labels: the ones the view pass placed when the camera last rested, beside their anchors.
    if (v.labels.length && !v.hidden.has('label')) {
      ctx.font = `12px ${theme.font}`;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const l of v.labels) {
        const a = scene.byId.get(l.anchor) as PinItem | undefined;
        if (!a) continue;
        const [sx, sy] = at(a);
        const beside = l.side === 'right' || l.side === 'left';
        const tx = l.side === 'right' ? sx + l.gap : l.side === 'left' ? sx - l.gap : sx;
        const ty = sy + (beside ? 0 : l.dy);
        ctx.textAlign = l.side === 'right' ? 'left' : l.side === 'left' ? 'right' : 'center';
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = 3;
        ctx.strokeText(l.text, tx, ty);
        ctx.fillStyle = v.hover === l.anchor || v.selection.has(l.anchor) ? theme.accent : theme.label;
        ctx.fillText(l.text, tx, ty);
      }
    }

    // Pins, batched by style. A Pin being saved is drawn hollow after the batches.
    if (!v.hidden.has('pin')) {
      const colourOf = (style: string) => {
        const g = style.slice(4) as ElementGroup | 'none';
        return g === 'none' ? theme.pinNone : GROUP_COLORS[g]?.[theme.mode] ?? theme.pinNone;
      };
      // Under every dot, so a sign never hides a Pin beside it. The icon's box is 0 -960 960 960.
      const k = MAP_SIGN.side / 960;
      const sign = this.places.length ? (this.mapSign ??= new Path2D(TYPE_ICON_PATHS.map)) : null;
      for (const p of this.places) {
        if (!sign) break;
        const [sx, sy] = at(p);
        if (sx < -20 || sy < -20 || sx > view.w + 20 || sy > view.h + 20) continue;
        ctx.save();
        ctx.translate(sx + MAP_SIGN.x - MAP_SIGN.side / 2, sy + MAP_SIGN.y + MAP_SIGN.side / 2);
        ctx.scale(k, k);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = 3.5 / k;
        ctx.stroke(sign);
        ctx.fillStyle = theme.label;
        ctx.fill(sign);
        ctx.restore();
      }
      if (lit.size) {
        for (const [r, colour] of [[LIT.rim, theme.accent], [LIT.r, RING.light]] as const) {
          ctx.fillStyle = colour;
          ctx.beginPath();
          for (const pins of this.pinsByStyle.values()) for (const p of pins) {
            if (!lit.has(p.id)) continue;
            const [sx, sy] = at(p);
            ctx.moveTo(sx + r, sy);
            ctx.arc(sx, sy, r, 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = theme.pinRing;
      const hollow: [PinItem, string][] = [];
      for (const [style, pins] of this.pinsByStyle) {
        const colour = colourOf(style);
        ctx.fillStyle = colour;
        ctx.beginPath();
        for (const p of pins) {
          if (saving.has(p.id)) {
            hollow.push([p, colour]);
            continue;
          }
          const [sx, sy] = at(p);
          if (sx < -10 || sy < -10 || sx > view.w + 10 || sy > view.h + 10) continue;
          ctx.moveTo(sx + PIN_R, sy);
          ctx.arc(sx, sy, PIN_R, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();
      }
      for (const [p, colour] of hollow) {
        const [sx, sy] = at(p);
        ctx.beginPath();
        ctx.arc(sx, sy, PIN_R, 0, Math.PI * 2);
        ctx.fillStyle = theme.frame;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
    }
    const ring = (it: Item | undefined, color: string, w: { r: number; w: number }) => {
      if (!it || it.kind !== 'pin' || v.hidden.has('pin')) return;
      const [sx, sy] = at(it);
      ctx.beginPath();
      ctx.arc(sx, sy, w.r, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = w.w;
      ctx.stroke();
    };
    // Sketches: a dashed rim and no fill, ringed as a Pin is when selected.
    for (const k of v.sketches ?? []) {
      const on = sketchOn(k);
      if (!on) continue;
      ctx.beginPath();
      ctx.arc(on[0], on[1], SKETCH_RIM.r, 0, Math.PI * 2);
      ctx.setLineDash([2.5, 2]);
      ctx.strokeStyle = theme.label;
      ctx.lineWidth = SKETCH_RIM.w;
      ctx.stroke();
      ctx.setLineDash([]);
      if (v.lifted === `sketch:${k.id}`) {
        ctx.beginPath();
        ctx.arc(on[0], on[1], LIFT_RING.r, 0, Math.PI * 2);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = LIFT_RING.w;
        ctx.stroke();
      }
      if (v.sketchSelected === k.id) {
        ctx.beginPath();
        ctx.arc(on[0], on[1], SKETCH_SELECTED_RING.r, 0, Math.PI * 2);
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = SKETCH_SELECTED_RING.w;
        ctx.stroke();
      }
    }
    for (const id of v.marked) ring(scene.byId.get(id), theme.accent, MARK_RING);
    for (const id of v.selection) ring(scene.byId.get(id), theme.accent, SELECT_RING);
    if (v.hover && !v.selection.has(v.hover)) ring(scene.byId.get(v.hover), theme.hover, SELECT_RING);
    if (v.lifted) ring(scene.byId.get(v.lifted), theme.accent, LIFT_RING);
    if (v.overlay) drawOverlay(ctx, v.overlay, screen, theme);
    this.lastDrawMs = performance.now() - t0;
  }

  /** The width of a region's or a line's name. */
  measureName(text: string, theme: Theme): number {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.font = `italic 12px ${theme.font}`;
    return this.ctx.measureText(text).width;
  }

  /** The label candidates on screen, in the list's order. */
  measure(text: string, theme: Theme): number {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.font = `12px ${theme.font}`;
    return this.ctx.measureText(text).width;
  }
}


