import { describe, expect, it } from 'vitest';
import { unreadWords } from './words';

describe('what of a folder could not be read', () => {
  it('its files, its folders, or both in one line; with neither, none', () => {
    expect([unreadWords(1, 0), unreadWords(2, 0)]).toEqual(['1 file could not be read.', '2 files could not be read.']);
    expect([unreadWords(0, 1), unreadWords(0, 2)]).toEqual(['1 folder could not be read.', '2 folders could not be read.']);
    expect([unreadWords(1, 2), unreadWords(1200, 1)]).toEqual(['1 file and 2 folders could not be read.', '1,200 files and 1 folder could not be read.']);
    expect(unreadWords(0, 0)).toBeNull();
  });
});
