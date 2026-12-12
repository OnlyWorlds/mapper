// Labels where they fit: the candidates in the list's order (most linked first, ties by name),
// placed greedily in screen space, at most `max`, none over another and none under the page's own
// boxes over the map (the card or the List, the zoom column), chosen again when the camera rests
// and when those boxes open, close or change size.
import type { PlacedLabel } from './hit';

export interface LabelCandidate {
  anchor: string;
  text: string;
  /** The anchor's place on screen, CSS pixels. */
  sx: number;
  sy: number;
  /** This anchor's own gap to its text, where it is drawn wider than the rest (a near icon in 3D). */
  gap?: number;
}

export interface PlaceOptions {
  w: number;
  h: number;
  max: number;
  /** The text's height in CSS pixels. */
  font: number;
  /** The gap between the point and the text. */
  gap: number;
  /**
   * Boxes over the map, [x0, y0, x1, y1] in the same CSS pixels: a name never runs under one. A name
   * whose right side would reach one sits on its point's left; when neither side is clear it is left out.
   */
  avoid?: readonly (readonly number[])[];
}

export interface Placed extends PlacedLabel {
  text: string;
  /** Which side of the point the text sits. */
  side: 'right' | 'left';
}

function overlaps(a: readonly number[], b: readonly number[]): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

export function placeLabels(cands: readonly LabelCandidate[], measure: (text: string) => number, o: PlaceOptions): Placed[] {
  const out: Placed[] = [];
  const half = o.font / 2 + 2;
  for (const c of cands) {
    if (out.length >= o.max) break;
    if (c.sx < 0 || c.sy < 0 || c.sx > o.w || c.sy > o.h) continue;
    const tw = measure(c.text) + 6;
    const gap = c.gap ?? o.gap;
    const right: [number, number, number, number] = [c.sx + gap, c.sy - half, c.sx + gap + tw, c.sy + half];
    const left: [number, number, number, number] = [c.sx - gap - tw, c.sy - half, c.sx - gap, c.sy + half];
    for (const [rect, side] of [[right, 'right'], [left, 'left']] as const) {
      if (rect[0] < 0 || rect[2] > o.w || rect[1] < 0 || rect[3] > o.h) continue;
      if (out.some((p) => overlaps(p.rect, rect))) continue;
      if (o.avoid?.some((b) => overlaps(b, rect))) continue;
      out.push({ anchor: c.anchor, text: c.text, rect, side });
      break;
    }
  }
  return out;
}
