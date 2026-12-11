import { describe, expect, it } from 'vitest';
import { GraphCache, graphSig } from './scene';
import { seqOf, WorldStore } from './store';

const MAP = '0195d000-0000-7000-8000-000000000001';
const PIN = '0195d000-0000-7000-8000-000000000010';
const pin = (seq: number | undefined, x = 10) => ({ id: PIN, type: 'pin', map: MAP, element_type: 'location', element_id: 'e', x, y: 20, ...(seq === undefined ? {} : { change_seq: seq }) });

describe('seqOf: keel change_seq as served', () => {
  it('a whole number is the seq', () => {
    expect(seqOf({ id: 'a', change_seq: 41 })).toBe(41);
    expect(seqOf({ id: 'a', change_seq: 0 })).toBe(0);
  });
  it('anything else is none: the row is never written to', () => {
    for (const v of [undefined, null, '41', 4.5, -1, Number.NaN]) expect(seqOf({ id: 'a', change_seq: v })).toBeNull();
    expect(seqOf(undefined)).toBeNull();
  });
});

describe('the store never goes back to an older row', () => {
  it('a row with a lower seq never replaces a higher one', () => {
    const s = new WorldStore();
    s.put('pin', [pin(51, 300)]);
    expect(s.put('pin', [pin(50, 100)])).toBe(0);
    expect(s.get(PIN)?.x).toBe(300);
    expect(seqOf(s.get(PIN))).toBe(51);
  });
  it('a higher seq replaces, and the store version moves', () => {
    const s = new WorldStore();
    s.put('pin', [pin(50, 100)]);
    const v = s.version(PIN);
    expect(s.put('pin', [pin(51, 300)])).toBe(1);
    expect(s.get(PIN)?.x).toBe(300);
    expect(s.version(PIN)).toBeGreaterThan(v);
  });
  it('the same seq with another body is taken (a row read again, expanded or not)', () => {
    const s = new WorldStore();
    s.put('pin', [pin(50, 100)]);
    expect(s.put('pin', [{ ...pin(50, 100), name: 'again' }])).toBe(1);
  });
  it('the element page putting back its earlier read never moves a Pin back', () => {
    const s = new WorldStore();
    const early = pin(50, 100);
    s.put('pin', [early]);
    s.put('pin', [pin(52, 400)]); // the board's move landed
    s.put('pin', [early]); // the element page's cached Pins, put again on its visit
    expect(s.get(PIN)?.x).toBe(400);
  });
});

describe('remove and gone', () => {
  it('a removed row leaves the store and its map index', () => {
    const s = new WorldStore();
    s.put('pin', [pin(50)]);
    expect(s.remove(PIN)).toBe(true);
    expect(s.has(PIN)).toBe(false);
    expect(s.onMap('pin', MAP)).toHaveLength(0);
    expect(s.isGone(PIN)).toBe(true);
  });
  it('a stale read of a removed row never brings it back (gone at the last seq held)', () => {
    const s = new WorldStore();
    s.put('pin', [pin(50)]);
    s.remove(PIN);
    expect(s.put('pin', [pin(50)])).toBe(0);
    expect(s.put('pin', [pin(49)])).toBe(0);
    expect(s.put('pin', [pin(undefined)])).toBe(0);
    expect(s.has(PIN)).toBe(false);
  });
  it("a 410's seq is kept as the gone seq", () => {
    const s = new WorldStore();
    s.put('pin', [pin(50)]);
    s.remove(PIN, 60);
    expect(s.put('pin', [pin(55)])).toBe(0);
    expect(s.put('pin', [pin(61)])).toBe(1);
    expect(s.isGone(PIN)).toBe(false);
    expect(s.onMap('pin', MAP)).toHaveLength(1);
  });
  it('removing a row not held still marks it gone', () => {
    const s = new WorldStore();
    expect(s.remove(PIN, 7)).toBe(false);
    expect(s.put('pin', [pin(7)])).toBe(0);
    expect(s.put('pin', [pin(8)])).toBe(1);
  });
});

describe('the graph signature: ids and the store version', () => {
  const rows = (ids: string[]) => ids.map((id) => ({ id }));
  it('a removed row changes it where a sum of versions would not', () => {
    // versions 1+4 and 2+3 sum alike: the old signature (rung|count|sum) collided here.
    const v1 = new Map([['a', 1], ['b', 4]]);
    const v2 = new Map([['a', 2], ['c', 3]]);
    expect(graphSig('owner', rows(['a', 'b']), (id) => v1.get(id) ?? 0)).not.toBe(graphSig('owner', rows(['a', 'c']), (id) => v2.get(id) ?? 0));
  });
  it('the order the bodies come in does not change it', () => {
    const v = (id: string) => id.charCodeAt(0);
    expect(graphSig('owner', rows(['a', 'b', 'c']), v)).toBe(graphSig('owner', rows(['c', 'a', 'b']), v));
  });
  it('a body change misses the kept graph; an unchanged list hits it', () => {
    const s = new WorldStore();
    s.put('location', [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
    const cache = new GraphCache();
    cache.get('m', s.ofType('location'), 'owner', (id) => s.version(id));
    cache.get('m', s.ofType('location'), 'owner', (id) => s.version(id));
    expect(cache.hits).toBe(1);
    s.put('location', [{ id: 'a', name: 'A2' }]);
    cache.get('m', s.ofType('location'), 'owner', (id) => s.version(id));
    expect(cache.misses).toBe(2);
  });
});
