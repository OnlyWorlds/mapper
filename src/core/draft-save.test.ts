import { describe, expect, it } from 'vitest';
import { addPin, addSketch, addZone, newDraft, removeSketch, typeSketches, type Draft } from './draft';
import { BATCH_BYTES, batchesOf, outOrder, pictureKey, readBatch, readRow, rowsMayBeThere, saveCounts, saveItems, saveNeeds, sending, sentForm, staysWords, takenOff, touched, written, type SaveItem } from './draft-save';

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
    const d = draft();
    const at = { ...d, zones: d.zones.map((z, i) => ({ ...z, start: i ? null : 0, end: 320 })) };
    expect(saveItems(at, URL_).slice(1, 3).map((i) => ['start_date' in i.element, i.element.start_date, i.element.end_date])).toEqual([[true, 0, 320], [false, undefined, 320]]);
  });

  it('says what is still to be chosen', () => {
    expect(saveNeeds(draft())).toEqual({ world: false, types: 1 });
    expect(saveNeeds({ ...typeSketches(draft(), 'location'), world: null })).toEqual({ world: true, types: 0 });
  });

  it('counts every row it writes, and calls new only what is not in the world yet', () => {
    const d = typeSketches(draft(), 'location');
    expect(saveCounts(d)).toMatchObject({ pins: 2, regions: 1, roads: 1, made: new Map([['location', 1]]) });
    expect(saveCounts({ ...d, left: { [d.sketches[0].element]: { world: W.id, type: 'location', body: {} } } }).made.size).toBe(0);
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
  it('an answer that is not the server’s is no save: no flag, no slots, or too few of them', () => {
    for (const a of [{}, null, { errors: false }, { errors: false, items: [ok] }] as never[]) expect(readBatch(items, a)).toEqual({ is: 'unread' });
  });
  it('errors with none named is a refusal, never a save', () => {
    expect(readBatch(items, { errors: true, items: [ok, ok, ok] })).toEqual({ is: 'refused', item: null, error: null });
  });
});

describe('a save pressed again', () => {
  const body = { id: 'a', name: 'Reach', map: 'm', x: 1, y: 2, atlas_color: '#111111' };
  const sent = { type: 'pin', body };
  const row = (o: object = {}) => ({ ...body, change_seq: 9, ...o });
  it('patches what the person changed since, only where the world does not have it yet', () => {
    expect(readRow(sent, { ...body, x: 5, atlas_color: undefined }, row())).toEqual({ patch: { x: 5, atlas_color: null }, changed: [], theirs: [] });
    expect(readRow(sent, { ...body, x: 5 }, row({ x: 5 }))).toEqual({ patch: {}, changed: [], theirs: [] });
  });
  it('a place or a link somebody else changed is told, a name or a colour is theirs, and neither is patched', () => {
    expect(readRow(sent, body, row({ x: 77, map: 'n', atlas_color: '#222222', description: 'three pages' }))).toEqual({ patch: {}, changed: ['map', 'x'], theirs: ['atlas_color'] });
    // Changed on both sides: theirs is not written over, and the person hears of it.
    expect(readRow(sent, { ...body, x: 5, name: 'New' }, row({ x: 77, name: 'Their' }))).toEqual({ patch: {}, changed: ['name', 'x'], theirs: [] });
  });
  it('told once at a seq, it is left so; changed on the draft since, that goes in; changed in the world since, it is told anew', () => {
    const told = { ...sent, told: { seq: 9, ours: { x: 1 } } };
    expect(readRow(told, body, row({ x: 77 })).theirs).toEqual(['x']);
    expect(readRow(told, body, row({ x: 78, change_seq: 10 })).changed).toEqual(['x']);
    expect(readRow(told, { ...body, x: 4 }, row({ x: 77 })).patch).toEqual({ x: 4 });
  });
  it('a link a delete has emptied is set again; one whose target has been there all along was emptied by somebody', () => {
    expect(readRow(sent, body, row({ map: null })).patch).toEqual({ map: 'm' });
    expect(readRow(sent, body, row({ map: null }), new Set(['m']))).toEqual({ patch: {}, changed: ['map'], theirs: [] });
  });
  it('the two halves of a pin’s element are written together', () => {
    const pin = { ...body, element_type: 'character', element_id: 'c1' };
    expect(readRow({ type: 'pin', body: pin, unknown: true }, pin, row({ element_type: 'character', element_id: 'c2' })).patch).toEqual({ element_type: 'character', element_id: 'c1' });
  });
  it('a value sent since is the draft’s own, whether its answer came or not', () => {
    const it2 = (x: number) => ({ type: 'pin', element: { ...body, x } });
    const d = { sketches: [{ id: 'a' }] } as never;
    const moved = sending(it2(300), d, sent);
    expect(moved.also).toEqual({ x: [300] });
    expect(readRow(moved, body, row({ x: 300 })).patch).toEqual({ x: 1 });
    expect(readRow(moved, { ...body, x: 300 }, row({ x: 555 }))).toEqual({ patch: {}, changed: ['x'], theirs: [] });
    expect(written(moved, { x: 300 }, 12)).toEqual({ type: 'pin', body: { ...body, x: 300 } });
  });
  it('with no record of the first send, the drawing decides where a row lies, and a name is asked', () => {
    expect(readRow({ ...sent, unknown: true }, body, row({ x: 77, name: 'Their' }))).toEqual({ patch: { x: 1 }, changed: ['name'], theirs: [] });
  });
  it('a row is touched by a value never sent or a field filled, not by what the server adds or a delete empties', () => {
    expect(touched(sent, row({ map: null, created_by: 'u', updated_at: 'now', z: null, description: '', x_served_trimmed: ['a'] }))).toBe(false);
    for (const o of [{ x: 3 }, { description: 'pages' }, { atlas_label: 'big' }, { x_note: 1 }, { name: 'Other' }]) expect(touched(sent, row(o)), JSON.stringify(o)).toBe(true);
  });
  it('what stays is named: one, two, or three and the rest', () => {
    expect([[], ['Old mill'], ['A', 'B'], ['A', 'B', 'C', 'D', 'E']].map((n) => staysWords(n, 'Sikelia'))).toEqual([null, '“Old mill” stays in Sikelia.', '“A” and “B” stay in Sikelia.', '“A”, “B”, “C” and 2 more stay in Sikelia.']);
  });
  it('a placed element’s name is not remembered for its Pin, nor patched; a sketch’s is', () => {
    const d = typeSketches(draft(), 'location');
    const [placed, sketched] = saveItems(d, URL_).filter((i) => i.type === 'pin');
    expect(sentForm(placed, d).body).not.toHaveProperty('name');
    expect(sentForm(sketched, d).body.name).toBe('Old mill');
    expect(readRow(sentForm(placed, d), placed.element, { ...placed.element, name: 'Ada, renamed' })).toEqual({ patch: {}, changed: [], theirs: [] });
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

it('a row of the map may be there once one was sent, or while a batch is out with no answer; a picture, or an element it made, is none', () => {
  const save = (types: string[], lost: { at: number; row: string }[] = []) => ({ save: { world: W.id, picture: { sent: true, url: null }, sent: Object.fromEntries(types.map((type, i) => [String(i), { type, body: {} }])), lost } });
  expect(rowsMayBeThere({ save: null })).toBe(false);
  expect([[], ['location'], ['map'], ['pin'], ['zone'], ['marker']].map((t) => rowsMayBeThere(save(t)))).toEqual([false, false, true, true, true, true]);
  expect(rowsMayBeThere(save([], [{ at: 1, row: 'x' }]))).toBe(true);
});

it('the picture’s name on the media host is the Map’s id, with the ending its bytes have', () => {
  expect(pictureKey('w', 'm', 'image/webp')).toBe('u/w/m.webp');
  expect(pictureKey('w', 'm', 'image/jpeg')).toBe('u/w/m.jpg');
});
