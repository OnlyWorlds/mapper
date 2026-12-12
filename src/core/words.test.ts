import { describe, expect, it } from 'vitest';
import { countsLine, nameWords, partialCountsLine } from './words';

const c = { pins: 170, zones: 6, elements: 170, lines: 415, labels: 0 };

describe('the count line while a Map is read', () => {
  it('says only what is counted whole, and the rest as still being read', () => {
    expect(partialCountsLine({ ...c, zones: 0, lines: 0 }, { pins: false, zones: false, stopped: false })).toBe('170 pins so far · zones and links still being read');
    expect(partialCountsLine({ ...c, zones: 0, lines: 0 }, { pins: true, zones: false, stopped: false })).toBe('170 pins · zones and links still being read');
    expect(partialCountsLine({ ...c, lines: 0 }, { pins: true, zones: true, stopped: false })).toBe('170 pins · 6 zones · 170 elements · links still being read');
  });
  it('says not read yet when a failure stopped the read', () => {
    expect(partialCountsLine({ ...c, zones: 0, lines: 0 }, { pins: true, zones: false, stopped: true })).toBe('170 pins · zones and links not read yet');
  });
  it('counts everything once every read has landed', () => {
    expect(countsLine(c)).toBe('170 pins · 6 zones · 170 elements · 415 link lines');
  });
});

describe('what an element is called', () => {
  it('is its name, read or not', () => {
    expect(nameWords({ name: 'Treaty Council', served: true }, false)).toBe('Treaty Council');
  });
  it('says a body served with no name has none, never that it cannot be seen', () => {
    expect(nameWords({ name: null, served: true }, true)).toBe('An element with no name');
    expect(nameWords({ name: null, served: true }, false)).toBe('An element with no name');
  });
  it('is not read yet until every read has landed, and cannot be seen only then', () => {
    expect(nameWords({ name: null, served: false }, false)).toBe('Not read yet');
    expect(nameWords({ name: null, served: false }, true)).toBe('An element this reader cannot see');
  });
});
