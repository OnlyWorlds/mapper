// The line of time under a map: where a date stands on it, its dots, the one empty stretch drawn short, the
// steps along it and how long play stays at each. Pure: lengths are CSS pixels along the line, 0 its first date.

/** Two dates nearer than this on the line are one dot. */
export const DOT_PX = 6;
/** An empty stretch longer than all the rest together is drawn this long, or a quarter of the line where that is less. */
export const BREAK_PX = 44;

export interface TimeLine {
  length: number;
  /** The line's ends and every mark, in order, each where it stands. */
  knots: readonly { date: number; x: number }[];
  /** What is drawn: one dot for the dates too near each other to be told apart. */
  dots: readonly { x: number; dates: readonly number[] }[];
  /** The stretch drawn short, or null. */
  gap: { from: number; to: number } | null;
}

export function timeLine(marks: readonly number[], range: { min: number; max: number }, length: number): TimeLine {
  const dates = [...new Set([range.min, ...marks, range.max])].sort((a, b) => a - b);
  // One date alone stands in the middle: there is no first and last.
  if (dates.length === 1) return { length, knots: [{ date: dates[0], x: length / 2 }], dots: [{ x: length / 2, dates }], gap: null };
  const all = dates[dates.length - 1] - dates[0];
  let long = 0;
  let at = -1;
  for (let i = 1; i < dates.length; i++) if (dates[i] - dates[i - 1] > long) {
    long = dates[i] - dates[i - 1];
    at = i;
  }
  // With two dates there is no rest to make room for.
  const broken = dates.length > 2 && long > all - long;
  const short = broken ? Math.min(BREAK_PX, length / 4) : 0;
  const scale = broken ? (length - short) / (all - long) : length / all;
  const knots = dates.map((date, i) => ({ date, x: broken && i >= at ? (date - dates[0] - long) * scale + short : (date - dates[0]) * scale }));
  const dots: { x: number; dates: number[] }[] = [];
  const own = new Set(marks);
  for (const k of knots) {
    if (!own.has(k.date)) continue;
    const last = dots[dots.length - 1];
    if (last && k.x - last.x < DOT_PX) last.dates.push(k.date);
    else dots.push({ x: k.x, dates: [k.date] });
  }
  return { length, knots, dots, gap: broken ? { from: knots[at - 1].x, to: knots[at].x } : null };
}

/** A word that stands on the line's row of words, from its left edge to its right. */
type Box = readonly [number, number];
const apart = (a: Box, b: Box, gap: number) => a[1] + gap <= b[0] || b[1] + gap <= a[0];

/**
 * Where a word stands under its place on the line: its middle there, held between the row's ends. Null where it
 * would come nearer than `gap` to a word already there.
 */
export function wordAt(x: number, width: number, row: number, taken: readonly Box[], gap = 6): Box | null {
  const left = Math.max(0, Math.min(row - width, x - width / 2));
  const box: Box = [left, left + width];
  return width <= row && taken.every((t) => apart(box, t, gap)) ? box : null;
}

/** How many rows a text takes in a width, broken between its words as a page breaks it, and inside one that is longer than a row. */
export function rowsOf(text: string, width: number, measure: (t: string) => number): number {
  let rows = 1;
  let now = '';
  for (const word of text.split(' ')) {
    const next = now ? `${now} ${word}` : word;
    if (measure(next) <= width) {
      now = next;
      continue;
    }
    if (now) rows++;
    const w = measure(word);
    rows += Math.max(0, Math.ceil(w / width) - 1);
    now = word;
  }
  return rows;
}

/** Where a date stands on the line. */
export function xOf(l: TimeLine, date: number): number {
  const { knots } = l;
  if (date <= knots[0].date) return knots[0].x;
  for (let i = 1; i < knots.length; i++) {
    const [a, b] = [knots[i - 1], knots[i]];
    if (date <= b.date) return a.x + ((date - a.date) / (b.date - a.date)) * (b.x - a.x);
  }
  return knots[knots.length - 1].x;
}

/** The whole date at a place of the line. */
export function dateAt(l: TimeLine, x: number): number {
  const { knots } = l;
  if (x <= knots[0].x) return knots[0].date;
  for (let i = 1; i < knots.length; i++) {
    const [a, b] = [knots[i - 1], knots[i]];
    if (x <= b.x) return Math.round(a.date + (b.x > a.x ? (x - a.x) / (b.x - a.x) : 1) * (b.date - a.date));
  }
  return knots[knots.length - 1].date;
}

/** The mark nearest a place of the line, none farther than `reach` from it. */
export function markNear(l: TimeLine, x: number, reach = Infinity): number | null {
  let best: { date: number; d: number } | null = null;
  for (const dot of l.dots) for (const date of dot.dates) {
    const d = Math.abs(xOf(l, date) - x);
    if (d <= reach && (!best || d < best.d)) best = { date, d };
  }
  return best?.date ?? null;
}

/** The mark after a date, or before it; the last one holds. From all dates: the first, or the last. */
export function stepFrom(marks: readonly number[], date: number | null, by: 1 | -1): number {
  const last = marks.length - 1;
  if (date === null) return marks[by > 0 ? 0 : last];
  if (by > 0) return marks.find((m) => m > date) ?? marks[last];
  let i = last;
  while (i > 0 && marks[i] >= date) i--;
  return marks[i];
}

/** Where play goes when it is pressed: on from here, and from the first again where nothing comes after. */
export function playFrom(marks: readonly number[], date: number | null): number {
  return date === null || date >= marks[marks.length - 1] ? marks[0] : stepFrom(marks, date, 1);
}

/** How long play stays at a mark: long enough to read one name, and longer when more begins there. */
export function stopMs(begins: number): number {
  return Math.min(4000, 1300 + 350 * Math.max(0, begins - 1));
}
