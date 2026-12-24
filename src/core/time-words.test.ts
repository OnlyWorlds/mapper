import { describe, expect, it } from 'vitest';
import { dateFaultWords, datesLeftWords, leftDates, notThereWords, thereWords, typedDate } from './time-words';

const say = (n: number) => String(n);

describe('when a thing is there', () => {
  it('each kind of dates in its own words', () => {
    expect(thereWords({ start: 300, end: 450 }, say)).toBe('It is there from 300 until 450.');
    expect(thereWords({ start: 300, end: null }, say)).toBe('It is there from 300.');
    expect(thereWords({ start: null, end: 450 }, say)).toBe('It is there until 450.');
    expect(thereWords({ start: 300, end: 300 }, say)).toBe('It is there at 300 only.');
    expect(thereWords({ start: 300, end: 5 }, say, 'Akra')).toBe('Akra is there at 300 only.');
    expect(notThereWords(250, say, ['It is there from 300.'])).toBe('Not on the map at 250. It is there from 300.');
  });
});

describe('what is typed in a date field', () => {
  it('a whole number, below zero too, or nothing', () => {
    expect(['320', ' -12 ', '\u221212', '+4', '', '  ', '-0'].map(typedDate)).toEqual([320, -12, -12, 4, null, null, 0]);
  });
  it('anything else is no date', () => {
    for (const t of ['12.5', '1e3', 'that winter', '3 20', '0x10', '-']) expect(typedDate(t), t).toBeUndefined();
  });
});

describe('leaving a date field', () => {
  const world = { start: 100, end: 200 };
  it('saves what it says, held against the other', () => {
    expect(leftDates('start', { start: '150' }, world)).toEqual({ save: { start: 150 } });
    expect(leftDates('end', { end: '' }, world)).toEqual({ save: { end: null } });
    expect(leftDates('end', { end: '100' }, world)).toEqual({ save: { end: 100 } });
  });
  it('Until before From is refused at either field', () => {
    expect(leftDates('end', { end: '99' }, world)).toEqual({ fault: 'order' });
    expect(leftDates('start', { start: '201' }, world)).toEqual({ fault: 'order' });
  });
  it('a From that waited for its Until is saved with it, as one', () => {
    expect(leftDates('end', { start: '300', end: '400' }, world)).toEqual({ save: { start: 300, end: 400 } });
  });
  it('no number is refused, and holds nothing else back', () => {
    expect(leftDates('start', { start: 'soon' }, world)).toEqual({ fault: 'number' });
    expect(leftDates('end', { start: 'soon', end: '250' }, world)).toEqual({ save: { end: 250 } });
  });
  it('a date past what the server holds is refused, at either end of its reach and at neither number inside it', () => {
    const open = { start: null, end: null };
    for (const [t, ok] of [['2147483647', true], ['2147483648', false], ['-2147483648', true], ['-2147483649', false], ['99999999999999999999', false]] as const) {
      expect(leftDates('start', { start: t }, open), t).toEqual(ok ? { save: { start: Number(t) } } : { fault: 'range' });
    }
    // It holds nothing else back, and is not saved with the other.
    expect(leftDates('end', { start: '3000000000', end: '250' }, open)).toEqual({ save: { end: 250 } });
    expect(dateFaultWords('start', 'range')).toBe('Not saved: dates go from -2147483648 to 2147483647. Write one of those, or leave the field empty.');
    expect(datesLeftWords('The Fen', 'range')).toBe('The dates of The Fen were not saved: dates go from -2147483648 to 2147483647. Open its card to write them again.');
  });
  it('says what was not saved, then the one thing to do', () => {
    expect(dateFaultWords('end', 'order')).toBe('Not saved: Until is before From. Write a later one, or leave it empty.');
    expect(datesLeftWords('The Fen', 'order')).toBe('The dates of The Fen were not saved: Until was before From. Open its card to write them again.');
  });
});
