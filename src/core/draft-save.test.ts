import { describe, expect, it } from 'vitest';
import { addPin, addSketch, addZone, newDraft, removeSketch, typeSketches, type Draft } from './draft';
import { BATCH_BYTES, batchesOf, changedSince, outOrder, pictureKey, readBatch, saveCounts, saveItems, saveNeeds, saveWords, sentForm, takenOff, type SaveItem } from './draft-save';

const W = { id: '0195e000-0000-7000-8000-000000000001', name: 'Sikelia', private: false };
const ADA = { id: '0195e000-0000-7000-8000-000000000003', type: 'character', name: 'Ada' };
const URL_ = 'https://media.onlyworlds.com/u/w/m.webp';
function draft(): Draft {
  let d = newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: 9 }, world: W, location: ADA.id });
  d = addPin(d, ADA, 5, 6).draft;
  d = addSketch(d, 'Old mill', 9, 9).draft;
  d = addZone(d, 'polygon', [[1, 1], [9, 1], [9, 9]], { name: 'Reach', supertype: 'Territory', color: '#aa3300', opacity: 0.5 }).draft;
  return addZone(d, 'line', [[1, 1], [9, 1]]).draft;
}

describe('what a save writes', () => {
  it('every row once, each after the rows it links to', () => {
    const items = saveItems(typeSketches(draft(), 'location'), URL_);
    expect(items.map((i) => i.type)).toEqual(['map', 'zone', 'zone', 'location', 'pin', 'pin', 'marker', 'marker', 'marker', 'marker', 'marker']);
    expect(new Set(items.map((i) => i.element.id)).size).toBe(items.length);
    const seen = new Set([ADA.id]);
    for (const { element: e } of items) {
      for (const f of ['map', 'zone', 'element_id']) if (e[f]) expect(seen.has(e[f] as string)).toBe(true);
      seen.add(e.id);
    }
    expect(items[0].element).toMatchObject({ name: 'Coast', image_url: URL_, width: 800, height: 600, location: ADA.id });
    expect(items[0].element).not.toHaveProperty('parent_map');
    expect(items[1].element).toMatchObject({ shape: 'polygon', supertype: 'Territory', atlas_color: '#aa3300', atlas_opacity: 0.5 });
    expect(items[2].element).toEqual({ id: expect.any(String), name: '', shape: 'line' });
  });

  it('says what is still to be chosen', () => {
    expect(saveNeeds(draft())).toEqual({ world: false, types: 1 });
    expect(saveNeeds({ ...typeSketches(draft(), 'location'), world: null })).toEqual({ world: true, types: 0 });
  });

  it('says it in words, and leaves out what there is none of', () => {
    expect(saveWords(draft())).toBe('a map, 2 pins, 1 region, 1 road, 1 new element');
    expect(saveWords(typeSketches(addSketch(draft(), 'Inn', 1, 1).draft, 'location'))).toBe('a map, 3 pins, 1 region, 1 road, 2 new locations');
    expect(saveWords(newDraft({ name: '', picture: { width: 1, height: 1, type: 'image/webp', bytes: 1 } }))).toBe('a map');
    expect(saveCounts(typeSketches(draft(), 'location')).rows).toBe(saveItems(typeSketches(draft(), 'location'), URL_).length);
  });
});

describe('batches', () => {
  const pins = (n: number, name = ''): SaveItem[] => Array.from({ length: n }, (_, i) => ({ type: 'pin', element: { id: String(i), name } }));
  it('at most 1,000 rows each, in the list’s order', () => {
    const b = batchesOf(pins(2001));
    expect(b.map((x) => x.length)).toEqual([1000, 1000, 1]);
    expect(b.flat().map((i) => i.element.id)).toEqual(pins(2001).map((i) => i.element.id));
    expect(batchesOf(pins(1000))).toHaveLength(1);
    expect(batchesOf([])).toEqual([]);
  });
  it('and at most 2.5 MB of body each, counted in bytes and not in letters', () => {
    const b = batchesOf(pins(900, 'é'.repeat(2000)));
    expect(b.length).toBe(2);
    for (const items of b) expect(new TextEncoder().encode(JSON.stringify({ items, atomic: true, create_only: true })).length).toBeLessThanOrEqual(BATCH_BYTES);
  });
});

describe('a batch’s answer', () => {
  const items: SaveItem[] = ['a', 'b', 'c'].map((id) => ({ type: 'pin', element: { id } }));
  const ok = { status: 201 };
  const held = { status: 409, error: { code: 'id_conflict' } };
  it('with no errors: written', () => expect(readBatch(items, { errors: false, items: [ok, ok, ok] })).toEqual({ is: 'written' }));
  it('a row held: nothing was written, the 201s beside it included', () => {
    expect(readBatch(items, { errors: true, items: [held, ok, held] })).toEqual({ is: 'held', held: [items[0], items[2]] });
  });
  it('a row refused for what it says comes before any held one, the first of them named', () => {
    const bad = { status: 400, error: { code: 'invalid_link', message: 'no such element' } };
    expect(readBatch(items, { errors: true, items: [held, bad, bad] })).toMatchObject({ is: 'refused', item: items[1], error: bad.error });
  });
  it('another 409 is no held row', () => {
    expect(readBatch(items, { errors: true, items: [{ status: 409, error: { code: 'other' } }, ok, ok] }).is).toBe('refused');
  });
  it('errors with none named is a refusal, never a save', () => {
    expect(readBatch(items, { errors: true, items: [ok, ok, ok] })).toEqual({ is: 'refused', item: null, error: null });
  });
});

describe('a save pressed again', () => {
  it('patches only what the person changed since, and only where the world does not have it yet', () => {
    const sent = { id: 'a', x: 1, y: 2, atlas_color: '#111111' };
    const row = (o: object) => ({ id: 'a', x: 1, y: 2, atlas_color: '#111111', change_seq: 9, ...o });
    expect(changedSince(sent, { id: 'a', x: 5, y: 2 }, row({}))).toEqual({ x: 5, atlas_color: null });
    expect(changedSince(sent, { ...sent, x: 5 }, row({ x: 5 }))).toEqual({});
    // Moved in the world by someone else, untouched here: theirs stays.
    expect(changedSince(sent, sent, row({ x: 77 }))).toEqual({});
  });
  it('a placed element’s name is not remembered for its Pin, nor patched; a sketch’s is', () => {
    const d = typeSketches(draft(), 'location');
    const [placed, sketched] = saveItems(d, URL_).filter((i) => i.type === 'pin');
    expect(sentForm(placed, d).body).not.toHaveProperty('name');
    expect(sentForm(sketched, d).body.name).toBe('Old mill');
    expect(changedSince(sentForm(placed, d).body, placed.element, { id: placed.element.id, name: 'Ada, renamed' })).not.toHaveProperty('name');
  });
  it('rows taken off the draft since are deleted, nothing before what links to it', () => {
    const d = typeSketches(draft(), 'location');
    const items = saveItems(d, URL_);
    const sent = Object.fromEntries(items.map((i) => [i.element.id, sentForm(i, d)]));
    expect(takenOff(sent, items)).toEqual([]);
    const s = d.sketches[0];
    expect(takenOff(sent, saveItems(removeSketch(d, s.id), URL_))).toEqual([{ id: s.id, type: 'pin' }, { id: s.element, type: 'location' }]);
    expect(outOrder(items.map((i) => ({ id: i.element.id, type: i.type }))).map((r) => r.type)).toEqual([...Array(5).fill('marker'), 'pin', 'pin', 'zone', 'zone', 'location', 'map']);
  });
});

it('the picture’s name on the media host is the Map’s id, with the ending its bytes have', () => {
  expect(pictureKey('w', 'm', 'image/webp')).toBe('u/w/m.webp');
  expect(pictureKey('w', 'm', 'image/jpeg')).toBe('u/w/m.jpg');
});
