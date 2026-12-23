import { describe, expect, it } from 'vitest';
import { DOUBLE_MS, DoublePress, SecondHalf, mapsOfPlaces, NO_MAP_NAME, pathTo } from './ways';

const names = (steps: { name: string }[]) => steps.map((s) => s.name);

describe('the Maps a Location opens', () => {
  it('a Location named by a Map opens it; two such Maps go by hierarchy, then name', () => {
    const maps = [
      { id: 'open', name: 'Coast' },
      { id: 'b', name: 'Old town', location: 'town', hierarchy: 2 },
      { id: 'a', name: 'Town by night', location: 'town', hierarchy: 1 },
      { id: 'c', name: 'Mill', location: { id: 'mill', name: 'The mill' } },
      { id: 'd', name: 'Nowhere', location: null },
    ];
    expect([...mapsOfPlaces(maps, 'open')]).toEqual([['town', ['a', 'b']], ['mill', ['c']]]);
  });

  it('the open Map is no way in from itself', () => {
    expect(mapsOfPlaces([{ id: 'open', name: 'Town', location: 'town' }], 'open').size).toBe(0);
  });
});

describe('the path of parents', () => {
  it('runs from the outermost Map to the nearest parent, the Map itself left out', () => {
    const maps = [{ id: '1', name: 'World' }, { id: '2', name: 'Coast', parent_map: '1' }, { id: '3', name: 'Town', parent_map: { id: '2' } }, { id: '4', name: 'Harbour', parent_map: '3' }];
    expect(names(pathTo(maps, '4'))).toEqual(['World', 'Coast', 'Town']);
    expect(pathTo(maps, '1')).toEqual([]);
  });

  it('a loop ends the path: each Map once, whichever Map is open', () => {
    const maps = [{ id: 'a', name: 'A', parent_map: 'b' }, { id: 'b', name: 'B', parent_map: 'c' }, { id: 'c', name: 'C', parent_map: 'a' }, { id: 'd', name: 'D', parent_map: 'b' }, { id: 's', name: 'S', parent_map: 's' }];
    expect(names(pathTo(maps, 'a'))).toEqual(['C', 'B']);
    expect(names(pathTo(maps, 'd'))).toEqual(['A', 'C', 'B']);
    expect(pathTo(maps, 's')).toEqual([]);
  });

  it('a parent this reader is not served ends it, and a Map with no name says so', () => {
    expect(names(pathTo([{ id: '2', parent_map: 'gone' }, { id: '3', name: 'Town', parent_map: '2' }], '3'))).toEqual([NO_MAP_NAME]);
  });
});

describe('the second half of a double click on a button', () => {
  it('counts on the same button, and on nothing the first half put in its place', () => {
    const s = new SecondHalf();
    s.pressed('undo', 100, 100, 0);
    expect(s.astray('undo', 101, 100, 150)).toBe(false);
    expect(s.astray('redo', 101, 100, 150)).toBe(true);
    expect(s.astray(null, 101, 100, 150)).toBe(true);
  });

  it('a later press, one elsewhere, or one after a press on no button is a press of its own', () => {
    const s = new SecondHalf();
    s.pressed('row', 100, 100, 0);
    expect(s.astray('other', 100, 100, DOUBLE_MS + 1)).toBe(false);
    expect(s.astray('other', 140, 100, 100)).toBe(false);
    s.pressed(null, 100, 100, 0);
    expect(s.astray('other', 100, 100, 100)).toBe(false);
  });
});

describe('the second half of a double press that began on the map', () => {
  it('is no press on what the first half brought, whatever control it is; what was there already takes it', () => {
    const s = new SecondHalf();
    s.pressed('map', 100, 100, 0, new Set(['zoom']));
    expect(s.astray('discard', 101, 100, 150)).toBe(true);
    expect(s.astray(null, 101, 100, 150)).toBe(true);
    expect(s.astray('zoom', 110, 100, 150)).toBe(false);
    expect(s.astray('map', 101, 100, 150)).toBe(false);
    expect(s.astray('discard', 101, 100, DOUBLE_MS + 1)).toBe(false);
  });

  it('has none after a drag: the next press, on another page’s map even, is a press of its own', () => {
    const s = new SecondHalf();
    s.pressed('map', 100, 100, 0, new Set());
    s.ended(103, 99, 80);
    expect(s.astray('card', 103, 99, 200)).toBe(true);
    s.pressed('map', 100, 100, 1000, new Set());
    s.ended(180, 60, 1200);
    expect(s.astray('the next map', 180, 60, 1300)).toBe(false);
  });
});

describe('a double press', () => {
  it('goes to what the first press was on, whatever lies under the second', () => {
    const d = new DoublePress();
    d.first('town', 100, 100, 0);
    expect(d.down(101, 100, 150)).toBe(true);
    expect(d.second(103, 98, 200, 'other')).toBe('town');
    // It is spent: a third press starts again.
    expect(d.second(103, 98, 250)).toBeNull();
  });

  it('counts a second press on the same place where the view moved it', () => {
    const d = new DoublePress();
    d.first('town', 100, 100, 0);
    expect(d.second(400, 300, 200, 'town')).toBe('town');
  });

  it('a late press, a far one, or one after a press on nothing is a press of its own', () => {
    const d = new DoublePress();
    d.first('town', 100, 100, 0);
    expect(d.second(100, 100, DOUBLE_MS + 1, 'town')).toBeNull();
    expect(d.second(200, 100, 100)).toBeNull();
    d.first(null, 100, 100, 200);
    expect(d.second(100, 100, 300)).toBeNull();
  });

  it('tells a tap’s own click from a second press, wherever the tap was', () => {
    const d = new DoublePress();
    d.first(null, 100, 100, 0);
    expect(d.leftover(100, 100, 20)).toBe(true);
    expect(d.leftover(300, 100, 20)).toBe(false);
    d.first('town', 100, 100, 0);
    expect(d.leftover(100, 100, 20)).toBe(true);
    d.down(100, 100, 150);
    expect(d.leftover(100, 100, 200)).toBe(false);
  });

  it('knows at its start a press that may be the second, and times it from there', () => {
    const d = new DoublePress();
    d.first('town', 100, 100, 0);
    expect(d.down(108, 103, 400)).toBe(true);
    expect(d.second(116, 100, 400 + DOUBLE_MS)).toBe('town');
    d.first('town', 100, 100, 0);
    expect(d.down(300, 100, 100)).toBe(false);
    d.first(null, 100, 100, 0);
    expect(d.down(100, 100, 100)).toBe(false);
  });
});
