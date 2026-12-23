// What is drawn over the map while a region or a line is drawn, named or changed: the outline as it
// stands, the way to the pointer, the points and their handles, and the point that would take the next
// press, lit. All of it is a state handed in (ui/zones.ts holds it); nothing here is kept.
import { withAlpha } from '../core/zone-look';
import type { Theme } from './render';

type At = readonly [number, number];

export interface Overlay {
  shape: 'polygon' | 'line';
  /** In the Map's frame, in the outline's order. */
  points: readonly At[];
  /** Still being drawn: a region's last edge is not there yet. */
  open: boolean;
  colour: string;
  dashed: boolean;
  /** The fill's strength, 0 to 1 (a region), and the line's own. */
  fill: number;
  stroke: number;
  /** Where the next point would land, or null with no pointer over the map. */
  next: At | null;
  /** A stroke being traced, as the hand has it. */
  trail: readonly At[] | null;
  /** Points are shown as handles; `chosen` is the one selected. */
  handles: boolean;
  chosen: number | null;
  /** The handles that add a point, at the middle of their edges. */
  mids: readonly At[];
  /** The handle that moves the whole shape: a place on the map and how far from it on screen. */
  centre: { at: At; dx: number; dy: number } | null;
  /** Lit: the point of another region this lands on, or the first point when a press there finishes. */
  light: At | null;
}

export const POINT_R = 5;
export const MID_R = 3.5;
export const CENTRE_R = 11;
const LIGHT_R = 10;

export function drawOverlay(ctx: CanvasRenderingContext2D, o: Overlay, screen: (x: number, y: number) => [number, number], theme: Theme): void {
  const pts = o.points.map(([x, y]) => screen(x, y));
  const path = (list: readonly (readonly [number, number])[], close: boolean) => {
    ctx.beginPath();
    list.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (close) ctx.closePath();
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // The line itself, on a halo, so it reads on a dark picture and a light one.
  const line = (width: number, dash: number[], colour: string) => {
    ctx.setLineDash([]);
    ctx.strokeStyle = theme.halo;
    ctx.lineWidth = width + 2.5;
    ctx.stroke();
    ctx.setLineDash(dash);
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  const next = o.next ? screen(o.next[0], o.next[1]) : null;
  if (o.shape === 'polygon' && pts.length + (next ? 1 : 0) >= 3) {
    path(next && o.open ? [...pts, next] : pts, true);
    ctx.fillStyle = withAlpha(o.colour, o.fill);
    ctx.fill();
  }
  if (pts.length > 1) {
    path(pts, o.shape === 'polygon' && !o.open);
    line(2.25, o.dashed ? [6, 4] : [], withAlpha(o.colour, o.stroke));
  }
  if (o.trail && o.trail.length > 1) {
    path(o.trail.map(([x, y]) => screen(x, y)), false);
    line(2.25, [], o.colour);
  } else if (next && pts.length) {
    path([pts[pts.length - 1], next], false);
    line(1.5, [4, 4], o.colour);
  }
  const dot = ([x, y]: readonly [number, number], r: number, fill: string, edge: string, width: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = edge;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  if (o.handles) {
    for (const [x, y] of o.mids) dot(screen(x, y), MID_R, theme.frame, o.colour, 1.25);
    pts.forEach((p, i) => (o.chosen === i ? dot(p, POINT_R + 1.5, theme.accent, theme.pinRing, 2) : dot(p, POINT_R, theme.frame, o.colour, 2)));
  } else if (o.open) pts.forEach((p, i) => dot(p, i ? 3 : 4, i ? o.colour : theme.frame, i ? theme.pinRing : o.colour, i ? 1 : 2));
  if (o.centre) {
    const [bx, by] = screen(o.centre.at[0], o.centre.at[1]);
    const [x, y] = [bx + o.centre.dx, by + o.centre.dy];
    if (o.centre.dx || o.centre.dy) {
      path([[bx, by], [x, y]], false);
      line(1, [], o.colour);
    }
    dot([x, y], CENTRE_R, theme.frame, o.colour, 1.75);
    // Four arrows: it moves every way.
    ctx.strokeStyle = theme.label;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [tx, ty] = [x + ux * 6.5, y + uy * 6.5];
      ctx.moveTo(x, y);
      ctx.lineTo(tx, ty);
      ctx.moveTo(tx - ux * 2.5 + uy * 2.5, ty - uy * 2.5 + ux * 2.5);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx - ux * 2.5 - uy * 2.5, ty - uy * 2.5 - ux * 2.5);
    }
    ctx.stroke();
  }
  if (o.light) {
    const [x, y] = screen(o.light[0], o.light[1]);
    ctx.beginPath();
    ctx.arc(x, y, LIGHT_R, 0, Math.PI * 2);
    ctx.fillStyle = withAlpha(theme.accent, 0.22);
    ctx.fill();
    ctx.strokeStyle = theme.halo;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
}
