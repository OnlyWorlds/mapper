import { describe, expect, it } from 'vitest';
import {
  addPin, addSketch, addZone, changeZone, keptForm, moveMarker, movePin, moveSketch, newDraft, ORDER_STEP, outlineOf, removeMarker, removePin, removeSketch, removeZone, renameMap,
  renameSketch, setLocation, setOutline, setParent, setSketchType, setWorld, summaryOf, undoTo, typeSketches, unnamed, withNames, type Draft, type DraftWorld,
} from './draft';
import { isId } from './rows';

const OPEN: DraftWorld = { id: '0195e000-0000-7000-8000-000000000001', name: 'Sikelia', private: false };
const SHUT: DraftWorld = { ...OPEN, name: 'The Hidden Coast', private: true };
const ADA = { id: '0195e000-0000-7000-8000-000000000003', type: 'character', name: 'Ada of the Reeds' };
const PIC = { width: 800, height: 600, type: 'image/webp', bytes: 1234 };
const start = (world: DraftWorld | null = OPEN) => newDraft({ name: ' Coast ', picture: PIC, world }, 1000);
const SQUARE: [number, number][] = [[10, 10], [100, 10], [100, 100], [10, 100]];

describe('a draft map', () => {
  it('starts with the picture’s own size, an id of its own and nothing on it', () => {
    const d = start();
    expect(isId(d.id)).toBe(true);
    expect([d.name, d.width, d.height, d.pins, d.zones, d.save]).toEqual(['Coast', 800, 600, [], [], null]);
    expect(newDraft({ name: 'x', picture: PIC, location: ADA.id, parent: ADA.id })).toMatchObject({ world: null, location: null, parent: null });
  });

  it('places, moves and removes a Pin: whole numbers, inside the frame, the id made at once and kept', () => {
    const a = addPin(start(), ADA, 10.6, 9999, 2000);
    expect(isId(a.id)).toBe(true);
    expect(a.draft.pins[0]).toMatchObject({ id: a.id, x: 11, y: 600 });
    expect(a.draft.changed).toBe(2000);
    const b = movePin(a.draft, a.id!, -5, 20.4);
    expect(b.pins[0]).toMatchObject({ id: a.id, x: 0, y: 20 });
    expect(a.draft.pins[0].x).toBe(11);
    expect(removePin(b, a.id!).pins).toEqual([]);
    expect(removePin(b, 'none')).toBe(b);
    expect(movePin(b, a.id!, 0, 20)).toBe(b);
  });

  it('a map started in no world takes no element of one', () => {
    const d = start(null);
    expect(addPin(d, ADA, 1, 1)).toEqual({ draft: d, id: null });
  });

  it('a sketch has two ids from the start (its Pin’s, its element’s), a name, and a type once one is chosen', () => {
    const a = addSketch(start(null), ' Old mill ', 5, 5);
    const s = a.draft.sketches[0];
    expect([isId(s.id), isId(s.element), s.id !== s.element, s.name, s.type]).toEqual([true, true, true, 'Old mill', null]);
    expect(addSketch(a.draft, '  ', 5, 5).id).toBeNull();
    const b = setSketchType(addSketch(a.draft, 'Ferryman', 9, 9).draft, s.id, 'institution');
    const c = typeSketches(b, 'location');
    expect(c.sketches.map((k) => k.type)).toEqual(['institution', 'location']);
    expect(setSketchType(c, s.id, 'map')).toBe(c);
    expect(typeSketches(b, 'pin')).toBe(b);
    expect(renameSketch(moveSketch(c, s.id, 7, 8), s.id, 'Mill').sketches[0]).toMatchObject({ name: 'Mill', x: 7, y: 8 });
    expect(removeSketch(c, s.id).sketches).toHaveLength(1);
  });

  it('a Zone comes with its Markers in order, in steps, and goes with them', () => {
    const a = addZone(start(), 'polygon', SQUARE, { name: 'Reach', color: '#aa3300' });
    expect(outlineOf(a.draft, a.id!).map((k) => k.order)).toEqual([0, ORDER_STEP, 2 * ORDER_STEP, 3 * ORDER_STEP]);
    expect(addZone(start(), 'polygon', SQUARE.slice(0, 2)).id).toBeNull();
    expect(addZone(start(), 'line', SQUARE.slice(0, 2)).id).not.toBeNull();
    expect(changeZone(a.draft, a.id!, { opacity: 0.4, name: 'The Reach' }).zones[0]).toMatchObject({ name: 'The Reach', color: '#aa3300', opacity: 0.4 });
    const gone = removeZone(a.draft, a.id!);
    expect([gone.zones, gone.markers]).toEqual([[], []]);
  });

  it('an outline never falls under its fewest points', () => {
    const a = addZone(start(), 'polygon', SQUARE);
    const [m0, m1] = outlineOf(a.draft, a.id!);
    const three = removeMarker(a.draft, m0.id);
    expect(outlineOf(three, a.id!)).toHaveLength(3);
    expect(removeMarker(three, m1.id)).toBe(three);
    const r = addZone(start(), 'line', SQUARE.slice(0, 2));
    expect(removeMarker(r.draft, r.draft.markers[0].id)).toBe(r.draft);
    expect(moveMarker(a.draft, m0.id, -4, 7000).markers[0]).toMatchObject({ x: 0, y: 600 });
  });

  it('an edited outline keeps the ids of the points it kept, and makes one for each new point', () => {
    const a = addZone(start(), 'line', SQUARE.slice(0, 2));
    const other = addZone(a.draft, 'polygon', SQUARE);
    const [p, q] = outlineOf(other.draft, a.id!);
    const d = setOutline(other.draft, a.id!, [p, { x: 50, y: 12, order: 50 }, q]);
    const line = outlineOf(d, a.id!);
    expect(line.map((k) => k.order)).toEqual([0, 50, 100]);
    expect([line[0].id, line[2].id]).toEqual([p.id, q.id]);
    expect(isId(line[1].id)).toBe(true);
    expect(outlineOf(d, other.id!)).toHaveLength(4);
    expect(setOutline(d, a.id!, [p, { ...q, order: p.order }])).toBe(d);
    // A point of another outline is never taken over.
    expect(outlineOf(setOutline(d, a.id!, [p, { ...outlineOf(d, other.id!)[1], order: 100 }]), a.id!)[1].id).not.toBe(outlineOf(d, other.id!)[1].id);
  });

  it('never moves to another world once it places that world’s elements, or part of it is saved there', () => {
    const elsewhere = { id: '0195e000-0000-7000-8000-0000000000ff', name: 'Other', private: false };
    expect(setWorld(start(null), elsewhere).world?.id).toBe(elsewhere.id);
    expect(setWorld(start(), elsewhere).world?.id).toBe(elsewhere.id);
    const placed = addPin(start(), ADA, 1, 1).draft;
    expect(setWorld(placed, elsewhere)).toBe(placed);
    const half: Draft = { ...start(), save: { world: OPEN.id, picture: { sent: true, url: null }, sent: {} } };
    expect(setWorld(half, elsewhere)).toBe(half);
    expect(setWorld(half, SHUT).world).toEqual(SHUT);
  });

  it('a sketch’s type stays once its element has been sent as one', () => {
    const a = typeSketches(addSketch(start(), 'Mill', 1, 1).draft, 'location');
    const s = a.sketches[0];
    const sent: Draft = { ...a, save: { world: OPEN.id, picture: { sent: true, url: null }, sent: { [s.element]: { type: 'location', body: {} } } } };
    expect(setSketchType(sent, s.id, 'object')).toBe(sent);
    expect(setSketchType(a, s.id, 'object').sketches[0].type).toBe('object');
  });

  it('its Location and its parent can be taken off, or set to others of its world', () => {
    const d = newDraft({ name: 'x', picture: PIC, world: OPEN, location: ADA.id, parent: ADA.id });
    const off = setParent(setLocation(d, null), null);
    expect([off.location, off.parent]).toEqual([null, null]);
    expect(setLocation(off, ADA.id).location).toBe(ADA.id);
    expect(setLocation(start(null), ADA.id).location).toBeNull();
    expect(setParent(off, off.id)).toBe(off);
    const elsewhere = { id: '0195e000-0000-7000-8000-0000000000ff', name: 'Other', private: false };
    expect(setWorld(d, elsewhere)).toBe(d);
    expect(setWorld(off, elsewhere).world).toEqual(elsewhere);
  });

  const save = (sent = {}) => ({ world: OPEN.id, picture: { sent: true, url: null }, sent });
  it('an undo goes back to what was drawn, and keeps what a save has sent', () => {
    const one = addSketch(start(), 'Mill', 1, 1).draft;
    const two = addPin(typeSketches(one, 'location'), ADA, 5, 5).draft;
    const half: Draft = { ...two, save: save({ [two.sketches[0].element]: { type: 'location', body: {} } }) };
    const back = undoTo(half, one, 9000);
    expect([back.pins, back.save, back.changed]).toEqual([[], half.save, 9000]);
    // Its element is in the world as a location: that stays.
    expect(back.sketches[0].type).toBe('location');
    expect(undoTo(half, start())).toBe(half);
  });

  it('an undo never takes another world’s elements into the one it is saved in, and keeps a world chosen since', () => {
    const elsewhere = { id: '0195e000-0000-7000-8000-0000000000ff', name: 'Other', private: false };
    const placed = addPin(start(), ADA, 1, 1).draft;
    const moved = setWorld(removePin(placed, placed.pins[0].id), elsewhere);
    expect(undoTo(moved, placed).world).toEqual(OPEN);
    const half: Draft = { ...moved, save: { ...save(), world: elsewhere.id } };
    expect(undoTo(half, placed)).toBe(half);
    const none = start(null);
    expect(undoTo(setWorld(renameMap(none, 'North'), OPEN), none)).toMatchObject({ name: 'Coast', world: OPEN });
  });

  it('a sketch whose element was left in a world is that element there, of its type, and a new one elsewhere', () => {
    const a = typeSketches(addSketch(start(), 'Mill', 1, 1).draft, 'location');
    const el = a.sketches[0].element;
    const d: Draft = { ...a, left: { [el]: { world: OPEN.id, type: 'location', body: {} } } };
    expect(setSketchType(d, a.sketches[0].id, 'object')).toBe(d);
    expect(setWorld(d, SHUT).sketches[0].element).toBe(el);
    expect(setWorld(d, { id: '0195e000-0000-7000-8000-0000000000ff', name: 'Other', private: false }).sketches[0].element).not.toBe(el);
  });

  it('a map saved whole takes no act: it is changed in its world', () => {
    const d: Draft = { ...addPin(start(), ADA, 1, 1).draft, save: { ...save(), done: true } };
    expect([renameMap(d, 'x'), movePin(d, d.pins[0].id, 9, 9), undoTo(d, start())].every((x) => x === d)).toBe(true);
    expect([addPin(d, ADA, 2, 2).id, addSketch(d, 'x', 2, 2).id, addZone(d, 'polygon', SQUARE).id]).toEqual([null, null, null]);
    expect(summaryOf(d)).toMatchObject({ halfSaved: false, saved: true });
  });
});

describe('what is kept on the computer', () => {
  const full = (w: DraftWorld) => {
    let d = addPin(newDraft({ name: 'Coast', picture: PIC, world: w, location: ADA.id }), ADA, 5, 5).draft;
    d = addZone(addSketch(d, 'Old mill', 9, 9).draft, 'polygon', SQUARE, { name: 'Reach' }).draft;
    const pin = d.pins[0];
    const s = d.sketches[0];
    return {
      ...d,
      save: {
        world: w.id,
        picture: { sent: true, url: 'https://media.example/x.webp' },
        sent: {
          [pin.id]: { type: 'pin', body: { id: pin.id, name: ADA.name, element_id: ADA.id } },
          gone: { type: 'pin', body: { id: 'gone', name: ADA.name, element_id: ADA.id } },
          [s.element]: { type: 'location', body: { id: s.element, name: 'Old mill' } },
          [s.id]: { type: 'pin', body: { id: s.id, name: 'Old mill', element_id: s.element } },
        },
      },
    } satisfies Draft;
  };

  it('a private world’s names are not: its elements by id alone, its own name not at all', () => {
    const k = keptForm(full(SHUT));
    expect(JSON.stringify(k)).not.toMatch(/Ada|Hidden Coast/);
    expect(k.pins[0].element).toEqual({ id: ADA.id, type: 'character', name: null });
    expect(k.world).toEqual({ id: OPEN.id, name: null, private: true });
    // What was typed on this map stays.
    expect([k.name, k.sketches[0].name, k.zones[0].name, k.save!.sent[k.sketches[0].id].body.name]).toEqual(['Coast', 'Old mill', 'Reach', 'Old mill']);
  });

  it('nor what a later send and a telling added of them, and all the record is kept', () => {
    const d = full(SHUT);
    const pin = d.pins[0].id;
    const more: Draft = {
      ...d,
      save: { ...d.save, lost: [{ at: 5, row: pin }], sent: { ...d.save.sent, [pin]: { ...d.save.sent[pin], also: { x: [7], name: [ADA.name] }, told: { seq: 3, ours: { x: 7, name: ADA.name } }, unknown: true } } },
      left: { q: { world: OPEN.id, type: 'location', body: { name: 'Inn' } } },
    };
    const k = keptForm(more);
    expect(JSON.stringify(k)).not.toMatch(/Ada/);
    expect(k.save!.sent[pin]).toMatchObject({ also: { x: [7] }, told: { seq: 3, ours: { x: 7 } }, unknown: true });
    expect([k.save!.lost, k.left]).toEqual([more.save!.lost, more.left]);
    expect(keptForm(k)).toEqual(k);
  });

  it('a public world’s are', () => {
    const k = keptForm(full(OPEN));
    expect([k.world!.name, k.pins[0].element.name]).toEqual(['Sikelia', ADA.name]);
  });

  it('nothing hung on it from outside is written: no key, PIN or token', () => {
    const d = full(OPEN);
    const dirty = { ...d, key: 'ow_w_secret', world: { ...d.world, pin: '4821', token: 'ow_a_secret' }, save: { ...d.save, key: 'ow_w_secret' }, pins: d.pins.map((p) => ({ ...p, apiKey: 'ow_w_secret' })) } as unknown as Draft;
    expect(JSON.stringify(keptForm(dirty))).not.toMatch(/ow_|4821/);
    expect(keptForm(keptForm(d))).toEqual(keptForm(d));
  });

  it('names are asked for again by type, and put back without changing the map', () => {
    const k = keptForm(full(SHUT));
    expect([...unnamed(k)]).toEqual([['character', [ADA.id]]]);
    const n = withNames(k, new Map([[ADA.id, ADA.name]]));
    expect([n.pins[0].element.name, n.changed]).toEqual([ADA.name, k.changed]);
    expect(unnamed(n).size).toBe(0);
    expect(withNames(n, new Map([[ADA.id, ADA.name]]))).toBe(n);
  });

  it('the home’s line of it says what it holds and whether a save stopped half way', () => {
    expect(summaryOf(full(OPEN))).toMatchObject({ name: 'Coast', pins: 2, zones: 1, halfSaved: true });
    expect(summaryOf(renameMap(start(), 'North')).name).toBe('North');
  });
});
