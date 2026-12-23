import { mapSpace } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { addPin, addSketch, addZone, changeZone, newDraft, type Draft } from './draft';
import { saveItems } from './draft-save';
import { draftReading, draftSlice, heldUrl } from './draft-scene';
import { build, GraphCache } from './scene';
import type { Row } from './types';

const W = '0195e000-0000-7000-8000-000000000001';
const ADA = '0195e000-0000-7000-8000-000000000003';
const TOWN = '0195e000-0000-7000-8000-000000000004';

function draft(): Draft {
  let d = newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: 9 }, world: { id: W, name: 'Sikelia', private: true } });
  d = addPin(d, { id: ADA, type: 'character', name: 'Ada' }, 100, 90).draft;
  d = addPin(d, { id: TOWN, type: 'location', name: null }, 300, 200).draft;
  d = addSketch(d, 'Old mill', 9, 9).draft;
  const z = addZone(d, 'polygon', [[1, 1], [90, 1], [90, 90]], { name: 'Reach', supertype: 'Marsh' });
  d = changeZone(z.draft, z.id!, { color: '#c93a34', opacity: 0.5 });
  return addZone(d, 'line', [[1, 1], [9, 1]], { name: 'Road' }).draft;
}
const sceneOf = (d: Draft, bodyOf?: (id: string) => Row | undefined) => build({ slice: draftSlice(d, bodyOf), reading: draftReading(d), ground: null, rung: 'owner', complete: true, pictureSize: null, versionOf: () => 0, keeper: 'owner' }, new GraphCache());

describe('a draft drawn as a map', () => {
  it('has the picture’s size, its own picture and nothing left aside', () => {
    const d = draft();
    const s = sceneOf(d);
    expect(s.frame).toEqual({ w: 800, h: 600, from: 'written' });
    expect(s.items.find((i) => i.kind === 'picture')).toMatchObject({ url: heldUrl(d.id), rect: [0, 0, 800, 600] });
    expect(s.complete).toBe(true);
    // Said, and empty: null would be a scene that does not know.
    expect(s.out).toEqual({});
    expect(s.counts).toMatchObject({ pins: 2, zones: 2, regions: 1 });
  });

  it('has the look and the names it was given; an element whose name is not known has none', () => {
    const s = sceneOf(draft());
    expect(s.items.find((i) => i.kind === 'zone' && i.name === 'Reach')).toMatchObject({ colour: '#c93a34', opacity: 0.5, said: 'Marsh' });
    expect(s.items.flatMap((i) => (i.kind === 'label' ? [i.text] : []))).toEqual(['Ada']);
  });

  it('joins what it places where the page holds the elements’ own rows', () => {
    const rows = new Map<string, Row>([[ADA, { id: ADA, name: 'Ada', birthplace: TOWN }], [TOWN, { id: TOWN, name: 'Saltmarsh' }]]);
    expect(sceneOf(draft()).counts.lines).toBe(0);
    expect(sceneOf(draft(), (id) => rows.get(id)).counts.lines).toBe(1);
  });

  // What any other reader of the world is given after the save, read by the standard's own reader.
  it('lies where its rows will lie in the world, under the same ids', () => {
    let d = draft();
    d = { ...d, sketches: d.sketches.map((s) => ({ ...s, type: 'location' })) };
    const saved = mapSpace(saveItems(d, 'https://media.onlyworlds.com/x.webp').map((i) => ({ ...i.element, type: i.type })) as never[]);
    const { items } = sceneOf(d);
    for (const z of items.filter((i) => i.kind === 'zone')) expect(saved.zones.find((o) => o.zone === z.element)?.points.map((p) => p.slice(0, 2))).toEqual(z.points);
    for (const p of items.filter((i) => i.kind === 'pin')) expect(saved.pins.find((o) => o.pin === p.pin)).toMatchObject({ x: p.x, y: p.y, element_id: p.element });
    for (const s of d.sketches) expect(saved.pins.find((o) => o.pin === s.id)).toMatchObject({ x: s.x, y: s.y, element_id: s.element });
    expect([saved.zones.length, saved.pins.length]).toEqual([2, 3]);
  });
});
