import { formatStep } from '@onlyworlds/sdk/calendar';
import { describe, expect, it } from 'vitest';
import { BREAK_PX, dateAt, DOT_PX, markNear, playFrom, rowsOf, stepFrom, stopMs, timeLine, wordAt, xOf } from './time-line';
import { datesToMeasure } from './time-longest';

const line = (marks: number[], length = 600) => timeLine(marks, { min: marks[0], max: marks[marks.length - 1] }, length);

describe('the line is to scale', () => {
  it('each date where its share of the time puts it, the ends at the ends', () => {
    const l = line([0, 100, 250, 400]);
    expect(l.gap).toBeNull();
    expect([0, 100, 250, 400, 200].map((d) => Math.round(xOf(l, d)))).toEqual([0, 150, 375, 600, 300]);
  });
  it('one empty stretch longer than all the rest together is drawn short, and everything else to scale', () => {
    const l = line([-3000, 100, 200, 400]);
    expect(l.gap).toEqual({ from: 0, to: BREAK_PX });
    const rest = 600 - BREAK_PX;
    expect([100, 200, 400].map((d) => Math.round(xOf(l, d)))).toEqual([BREAK_PX, BREAK_PX + rest / 3, 600].map(Math.round));
  });
  it('a stretch as long as the rest together is not', () => {
    expect(line([0, 100, 200]).gap).toBeNull();
    expect(line([0, 101, 200]).gap).not.toBeNull();
  });
  it('two dates have no rest to make room for', () => {
    expect(line([0, 5000]).gap).toBeNull();
  });
  it('one date alone stands in the middle', () => {
    const l = line([320]);
    expect([l.dots, xOf(l, 320), dateAt(l, 0), dateAt(l, 599)]).toEqual([[{ x: 300, dates: [320] }], 300, 320, 320]);
  });
  it('a place on the line is the whole date there, across the break too', () => {
    const l = line([-3000, 100, 200, 400]);
    for (const d of [-3000, 100, 137, 200, 399, 400]) expect(dateAt(l, xOf(l, d))).toBe(d);
    expect([dateAt(l, -50), dateAt(l, 900)]).toEqual([-3000, 400]);
    expect(dateAt(l, BREAK_PX / 2)).toBe(-1450);
  });
  it('a reach wider than the marks has no dot at its end', () => {
    const l = timeLine([0, 100], { min: 0, max: 200 }, 600);
    expect(l.dots.map((d) => d.x)).toEqual([0, 300]);
  });
});

describe('the dots', () => {
  it('dates within six pixels are one dot, and no two dots stand nearer than that', () => {
    const l = line([0, 1, 2, 3, 300, 600]);
    expect(l.dots.map((d) => d.dates)).toEqual([[0, 1, 2, 3], [300], [600]]);
    const many = line(Array.from({ length: 2000 }, (_, i) => i));
    expect(many.dots.length).toBeLessThanOrEqual(600 / DOT_PX + 1);
    for (let i = 1; i < many.dots.length; i++) expect(many.dots[i].x - many.dots[i - 1].x).toBeGreaterThanOrEqual(DOT_PX);
    expect(many.dots.flatMap((d) => d.dates)).toHaveLength(2000);
  });
  it('a place near a dot is its nearest date, and none farther than the reach', () => {
    const l = line([0, 300, 600]);
    expect([markNear(l, 306, 8), markNear(l, 309, 8), markNear(l, 309)]).toEqual([300, null, 300]);
  });
});

describe('the words under the line', () => {
  it('a word stands under its place, held in the row, and gives way to one it would touch', () => {
    expect(wordAt(100, 40, 300, [])).toEqual([80, 120]);
    expect([wordAt(5, 40, 300, []), wordAt(299, 40, 300, [])]).toEqual([[0, 40], [260, 300]]);
    expect([wordAt(100, 40, 300, [[0, 74]]), wordAt(100, 40, 300, [[0, 75]]), wordAt(100, 40, 300, [[126, 200]]), wordAt(100, 400, 300, [])]).toEqual([[80, 120], null, [80, 120], null]);
  });
  it('a text takes the rows a page gives it, broken between words, and inside one longer than a row', () => {
    const w = (t: string) => t.length * 10;
    expect([rowsOf('Year 12', 100, w), rowsOf('Year twelve', 100, w), rowsOf('After the Falling of the Tower', 100, w), rowsOf('a Remembrances', 60, w)]).toEqual([1, 2, 3, 3]);
  });
  it('the longest date is looked for among all the line can say, not among the marks alone', () => {
    const calendar = { version: 1, grain: 'day', bundles: { months: { names: ['Thaw', 'The Long Remembering'], lengths: [30, 30] } }, eras: [{ name: 'Old', start: 0, direction: 'down' as const }, { name: 'New', start: 0 }, { name: 'After the Falling of the Tower', start: 6000 }] };
    const range = { min: -6000, max: 60000 };
    const longest = datesToMeasure(calendar, [range.min, range.max], range).map((d) => formatStep(calendar, d)).sort((a, b) => b.length - a.length)[0];
    expect(longest).toMatch(/^\d\d The Long Remembering, \d{3} After the Falling of the Tower$/);
    expect(datesToMeasure(null, [5], { min: 0, max: 9 })).toEqual([0, 9, 5]);
    expect(datesToMeasure(calendar, [], { min: -2147483648, max: 2147483647 }).length).toBeLessThan(10_000);
  });
});

describe('the steps', () => {
  const marks = [0, 1, 2, 300];
  it('mark to mark, each date of one dot too, and the last holds', () => {
    expect([stepFrom(marks, 0, 1), stepFrom(marks, 1, 1), stepFrom(marks, 2, 1), stepFrom(marks, 300, 1)]).toEqual([1, 2, 300, 300]);
    expect([stepFrom(marks, 300, -1), stepFrom(marks, 2, -1), stepFrom(marks, 0, -1)]).toEqual([2, 1, 0]);
    expect([stepFrom(marks, 150, 1), stepFrom(marks, 150, -1)]).toEqual([300, 2]);
    expect([stepFrom(marks, null, 1), stepFrom(marks, null, -1)]).toEqual([0, 300]);
  });
  it('play begins at the first, goes on from a date, and begins again past the last', () => {
    expect([playFrom(marks, null), playFrom(marks, 150), playFrom(marks, 300), playFrom(marks, 999), playFrom([5], null)]).toEqual([0, 300, 0, 0, 5]);
  });
  it('a stop is longer when more begins, up to a bound', () => {
    expect(stopMs(0)).toBe(stopMs(1));
    expect(stopMs(3)).toBeGreaterThan(stopMs(1));
    expect(stopMs(2000)).toBe(4000);
  });
});
