import { describe, expect, it } from 'vitest';
import { addPin, addSketch, addZone, keptForm, newDraft, setLocation, setParent, setSketchType, setWorld, type Draft } from './draft';
import { apart, freed, tied } from './draft-free';

const world = { id: '0195e000-0000-7000-8000-000000000001', name: 'Sikelia', private: true };
const other = { id: '0195e000-0000-7000-8000-000000000002', name: 'Other', private: false };
const ADA = '0195e000-0000-7000-8000-000000000003';
const open = { ...world, private: false };
const start = (w: typeof world | null = world): Draft => newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: 9 }, world: w });

describe('what ties a map to a world', () => {
  it('is something of it there, or of that world on it; never the choice alone', () => {
    const d = start();
    expect([tied(start(null)), tied(d), tied(addSketch(d, 'Mill', 1, 1).draft)]).toEqual([false, false, false]);
    expect(setWorld(d, other).world?.id).toBe(other.id);
    for (const t of [addPin(d, { id: ADA, type: 'character', name: 'Ada' }, 1, 1).draft, setLocation(d, ADA), setParent(d, ADA), { ...d, save: { world: world.id, picture: { sent: true, url: null }, sent: {} } }]) {
      expect(tied(t)).toBe(true);
      expect(setWorld(t, other).world?.id).toBe(world.id);
    }
  });
});

describe('a map let go of its world', () => {
  it('is the same drawing under ids of its own, in no world, with no note of a save', () => {
    let d = setLocation(start(open), ADA);
    d = addPin(d, { id: ADA, type: 'character', name: 'Ada' }, 10, 20).draft;
    d = addPin(d, { id: '0195e000-0000-7000-8000-000000000004', type: 'location', name: null }, 30, 40).draft;
    const s = addSketch(d, 'Mill', 50, 60);
    d = setSketchType(s.draft, s.id!, 'construct');
    d = addZone(d, 'polygon', [[1, 1], [90, 1], [90, 90]], { name: 'Reach', color: '#c93a34' }).draft;
    d = addZone(d, 'line', [[1, 1], [9, 1]]).draft;
    d = { ...d, save: { world: world.id, picture: { sent: true, url: null }, sent: {} }, left: { x: { world: world.id, type: 'location', body: {} } } };
    const f = freed(d, 5);
    expect(f).toMatchObject({ name: 'Coast', width: 800, height: 600, picture: d.picture, world: null, location: null, parent: null, pins: [], save: null, made: d.made, changed: 5 });
    expect(f.left).toBeUndefined();
    // An element placed is a sketch element from here on: by its name, or by its kind where its name is not known.
    expect(f.sketches.map(({ name, type, x, y }) => [name, type, x, y])).toEqual([['Ada', 'character', 10, 20], ['Location', 'location', 30, 40], ['Mill', 'construct', 50, 60]]);
    expect(f.zones.map(({ id: _, ...z }) => z)).toEqual(d.zones.map(({ id: _, ...z }) => z));
    expect(f.zones.map((z) => f.markers.filter((k) => k.zone === z.id).map((k) => [k.x, k.y, k.order]))).toEqual(d.zones.map((z) => d.markers.filter((k) => k.zone === z.id).map((k) => [k.x, k.y, k.order])));
    // An id is taken once: none of the old ones, which may be held there, goes along.
    const ids = (k: Draft) => [k.id, ...k.sketches.flatMap((x) => [x.id, x.element]), ...k.pins.map((p) => p.id), ...k.zones.map((z) => z.id), ...k.markers.map((m) => m.id)];
    const old = new Set([...ids(d), ADA, '0195e000-0000-7000-8000-000000000004']);
    expect(ids(f).filter((i) => old.has(i))).toEqual([]);
    expect(new Set(ids(f)).size).toBe(ids(f).length);
    expect([tied(f), setWorld(f, other).world?.id]).toEqual([false, other.id]);
  });

  it('takes no name of a private world along: it is written down in the browser from then on', () => {
    const f = freed(addPin(start(), { id: ADA, type: 'character', name: 'Ada' }, 10, 20).draft);
    expect(f.sketches.map((s) => s.name)).toEqual(['Character']);
    expect(JSON.stringify(keptForm(f))).not.toMatch(/Ada|Sikelia/);
  });
});

describe('a name told apart', () => {
  it('takes the first number that is free, and none where it is alone', () => {
    expect([apart('Isle', []), apart('Isle', ['Isle']), apart('Isle', ['Isle', 'Isle 2', 'Isle 4']), apart('Isle 2', ['Isle 2'])]).toEqual(['Isle', 'Isle 2', 'Isle 3', 'Isle 2 2']);
  });
});
