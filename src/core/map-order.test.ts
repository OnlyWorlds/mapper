import { describe, expect, it } from 'vitest';
import { mapTree, siblingOrder, type TreeRow } from './map-order';

const m = (id: string, name: string, parent: string | null = null, hierarchy: number | null = null): TreeRow => ({ id, name, parent, hierarchy });
const said = (rows: TreeRow[]) => mapTree(rows).map((o) => `${'  '.repeat(o.depth)}${o.map.name}`);

describe("a world's maps in its own order", () => {
  it('roots first, each map’s children under it, one step in, as deep as the world goes', () => {
    const rows = [
      m('c', 'Map of Abolla', 'i', 1),
      m('i', 'Sikelia', null, 0),
      m('g', 'Gela town', 'b', 2),
      m('b', 'Map of Gela', 'i', 1),
      m('x', 'Another world map'),
    ];
    expect(said(rows)).toEqual(['Sikelia', '  Map of Abolla', '  Map of Gela', '    Gela town', 'Another world map']);
  });

  it('siblings by hierarchy, absent last, then by name (numbers in number order), then by id', () => {
    const rows = [m('1', 'Deck 10', null, null), m('2', 'Deck 2', null, null), m('3', 'Cargo deck', null, 5), m('4', 'Helm', null, -1), m('6', 'Same'), m('5', 'Same')];
    expect(mapTree(rows).map((o) => o.map.id)).toEqual(['4', '3', '2', '1', '5', '6']);
    expect(siblingOrder(m('a', 'A', null, 1), m('b', 'B', null, null))).toBeLessThan(0);
    expect(siblingOrder(m('a', 'A', null, null), m('b', 'B', null, 0))).toBeGreaterThan(0);
  });

  it('a missing parent reads as no parent', () => {
    const rows = [m('a', 'Orphan', 'gone'), m('b', 'Root')];
    expect(mapTree(rows).map((o) => [o.map.name, o.depth])).toEqual([['Orphan', 0], ['Root', 0]]);
  });

  it('a cycle reads as no parent: every map on the loop stands at the top, what hangs from it under it', () => {
    const rows = [m('a', 'Alpha', 'b'), m('b', 'Beta', 'c'), m('c', 'Gamma', 'a'), m('d', 'Delta', 'b'), m('s', 'Self', 's')];
    expect(said(rows)).toEqual(['Alpha', 'Beta', '  Delta', 'Gamma', 'Self']);
  });

  it('every row comes out once, and a deep chain does not run out of stack', () => {
    const rows: TreeRow[] = [m('0', 'Map 0')];
    for (let i = 1; i < 20_000; i++) rows.push(m(String(i), `Map ${i}`, String(i - 1)));
    const out = mapTree(rows);
    expect(out.length).toBe(20_000);
    expect(out[19_999].depth).toBe(19_999);
  });

  it('nothing in, nothing out', () => {
    expect(mapTree([])).toEqual([]);
  });
});
