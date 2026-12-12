import { describe, expect, it } from 'vitest';
import { countsLine, partialCountsLine } from './words';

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
