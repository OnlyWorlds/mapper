import { FIELD_SCHEMA } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { dateOf, elementSpan, isDated, isMoment, marksOf, placeAmong, spanDateRange, spanShownAt, type Span } from './dates';

const span = (start: number | null, end: number | null): Span => ({ start, end });
const zone = (o: object) => elementSpan({ type: 'zone', ...o });
const at = (s: Span, ...dates: (number | null)[]) => dates.map((d) => spanShownAt(s, d));

describe('what is there at a date, row by row', () => {
  it('from its start up to, not including, its end', () => {
    expect(at(span(100, 200), 99, 100, 199, 200, 201)).toEqual([false, true, true, false, false]);
  });
  it('two that meet at a date are never both there, and never neither', () => {
    for (const d of [198, 199, 200, 201]) expect(at(span(100, 200), d)[0]).toBe(!at(span(200, null), d)[0]);
  });
  it('one that starts and ends on one date is a moment: there at that date', () => {
    expect(at(span(10, 10), 9, 10, 11)).toEqual([false, true, false]);
    expect(isMoment(span(10, 10))).toBe(true);
  });
  it('no start: from the beginning, until its end', () => {
    expect(at(span(null, 50), -1e9, 49, 50)).toEqual([true, true, false]);
  });
  it('no end: from its start on', () => {
    expect(at(span(200, null), 199, 200, 1e9)).toEqual([false, true, true]);
  });
  it('no date at all: always', () => {
    expect(at(span(null, null), -1e6, 0, 1e6)).toEqual([true, true, true]);
    expect(isDated(span(null, null))).toBe(false);
  });
  it('an end before its start: there at its start alone, never for ever', () => {
    expect(at(span(10, 5), 4, 5, 7, 10, 11)).toEqual([false, false, false, true, false]);
  });
  it('dates below zero, and zero itself, are dates', () => {
    expect(at(span(-20, 0), -21, -20, -1, 0)).toEqual([false, true, true, false]);
    expect([isDated(zone({ end_date: 0 })), isDated(zone({ start_date: '', end_date: null }))]).toEqual([true, false]);
  });
  it('all dates shows everything', () => {
    for (const s of [span(100, 200), span(10, 5), span(null, 1), span(null, null)]) expect(spanShownAt(s, null)).toBe(true);
  });
});

describe('whose date counts', () => {
  it('each type by its own fields, and no other type’s', () => {
    expect(elementSpan({ type: 'character', birth_date: 100 })).toEqual(span(100, null));
    expect(elementSpan({ type: 'creature', birth_date: 7 })).toEqual(span(7, null));
    expect(elementSpan({ type: 'collective', formation_date: 8 })).toEqual(span(8, null));
    expect(elementSpan({ type: 'institution', founding_date: 9 })).toEqual(span(9, null));
    expect(elementSpan({ type: 'location', founding_date: '40' })).toEqual(span(40, null));
    expect(elementSpan({ type: 'construct', start_date: 1, end_date: 2 })).toEqual(span(1, 2));
    expect(elementSpan({ type: 'event', start_date: 120, end_date: 140 })).toEqual(span(120, 140));
    expect(elementSpan({ type: 'relation', start_date: 3, end_date: 4 })).toEqual(span(3, 4));
    expect(elementSpan({ type: 'title', grant_date: 5, revoke_date: 9 })).toEqual(span(5, 9));
    expect(elementSpan({ type: 'law', date: 6 })).toEqual(span(6, null));
    expect(elementSpan({ type: 'event', birth_date: 100 })).toEqual(span(null, null));
  });
  it('a Narrative has none: its dates say when it is told', () => {
    expect(elementSpan({ type: 'narrative', start_date: 1, end_date: 2 })).toEqual(span(null, null));
  });
  it('none for a type without dates, a missing element or a type of somebody’s own', () => {
    for (const el of [{ type: 'object', start_date: 100 }, undefined, null, { type: 'toString' }, { type: 7, start_date: 1 }]) expect(elementSpan(el)).toEqual(span(null, null));
  });
  it('every field named is a whole number in the schema', () => {
    const named: [string, string][] = [['character', 'birth_date'], ['creature', 'birth_date'], ['collective', 'formation_date'], ['institution', 'founding_date'], ['location', 'founding_date'], ['construct', 'start_date'], ['construct', 'end_date'], ['event', 'start_date'], ['event', 'end_date'], ['relation', 'start_date'], ['relation', 'end_date'], ['title', 'grant_date'], ['title', 'revoke_date'], ['law', 'date'], ['zone', 'start_date'], ['zone', 'end_date']];
    for (const [type, field] of named) {
      expect((FIELD_SCHEMA as Record<string, Record<string, { type: string }>>)[type][field]?.type, `${type}.${field}`).toBe('integer');
      expect(isDated(elementSpan({ type, [field]: 1 })), `${type}.${field}`).toBe(true);
    }
  });
  it('text that is a number is a date; other text is none', () => {
    expect([dateOf('  '), dateOf('\t'), isDated(zone({ start_date: '  ' }))]).toEqual([null, null, false]);
    expect([dateOf('100'), dateOf('that winter'), dateOf(''), dateOf(true), dateOf([1]), dateOf(Infinity), dateOf(0)]).toEqual([100, null, null, null, null, null, 0]);
  });
});

describe('the marks and the reach', () => {
  it('each date where something begins or ends, once, in order', () => {
    expect(marksOf([span(100, 200), span(200, 300), span(-5, null), span(null, 100), span(null, null)])).toEqual([-5, 100, 200, 300]);
  });
  it('a moment is one mark: an end before its start is no date where anything ends', () => {
    expect(marksOf([span(10, 5), span(20, 20)])).toEqual([10, 20]);
    expect(spanDateRange([span(10, 5)], null)).toEqual({ min: 10, max: 10 });
  });
  it('the reach is the first and the last of them, widened to a date asked for', () => {
    expect(spanDateRange([span(100, 200), span(200, null), span(null, null)], null)).toEqual({ min: 100, max: 200 });
    expect(spanDateRange([span(100, 200)], 454)).toEqual({ min: 100, max: 454 });
    expect(spanDateRange([span(100, 200)], -20)).toEqual({ min: -20, max: 200 });
    expect(spanDateRange([span(null, null)], 454)).toBeNull();
  });
  it('between two marks the map is one map', () => {
    const marks = [0, 100, 200];
    expect(placeAmong(marks, 101)).toBe(placeAmong(marks, 199));
    const all = [null, -1, 0, 50, 100, 150, 200, 201].map((d) => placeAmong(marks, d));
    expect(new Set(all).size).toBe(all.length);
  });
});
