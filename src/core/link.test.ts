import { ELEMENT_TYPES, linkFields } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { busyWords, holdsLink, linePhrase, linkTargets, linkWords, noneFor, offerSheet, offerText, relationListFor, relationPlan, type End, type SheetInput } from './link';
import type { Row } from './types';

const ada: End = { id: 'a-ada', type: 'character', name: 'Ada' };
const harbour: End = { id: 'h-harbour', type: 'location', name: 'the Harbour' };
const mill: End = { id: 'm-mill', type: 'location', name: 'the Mill' };
const lamp: End = { id: 'o-lamp', type: 'construct', name: 'the Lamp' };

function input(start: End, other: End, rows: Record<string, Row> = {}, busy: string[] = [], swapped = false): SheetInput {
  return { start, other, swapped, rowOf: (id) => rows[id], nameOf: (id) => (rows[id]?.name as string) ?? null, busy: (id) => busy.includes(id) };
}

describe('the offer is linkFields exactly', () => {
  it('two types: grouped by the element that holds the field, the start’s group first, each in the table’s order', () => {
    const s = offerSheet(input(ada, harbour));
    const want = linkFields('character', 'location');
    expect(s.groups.map((g) => g.head)).toEqual(['On Ada', 'On the Harbour']);
    expect(s.groups.flatMap((g) => g.offers.map((o) => `${o.holder.id}.${o.field}`))).toEqual(want.map((f) => `${f.on === 'character' ? ada.id : harbour.id}.${f.field}`));
    expect(s.groups.flatMap((g) => g.offers).length).toBe(3);
    expect(s.swap).toBe(false);
    expect(s.filter).toBe(false);
    // From the other end the groups turn round, the same three.
    const back = offerSheet(input(harbour, ada));
    expect(back.groups.map((g) => g.head)).toEqual(['On the Harbour', 'On Ada']);
    expect(back.groups.flatMap((g) => g.offers).length).toBe(3);
  });
  it('one type twice: each field once, on the start, with Swap writing them on the other', () => {
    const s = offerSheet(input(harbour, mill));
    expect(s.swap).toBe(true);
    expect(s.groups).toHaveLength(1);
    expect(s.groups[0].head).toBe('On the Harbour');
    expect(s.groups[0].offers.map((o) => o.field)).toEqual(['parent_location', 'rival', 'partner', 'extraction_markets', 'industry_markets']);
    expect(s.groups[0].offers.every((o) => o.holder.id === harbour.id && o.other.id === mill.id)).toBe(true);
    const sw = offerSheet(input(harbour, mill, {}, [], true));
    expect(sw.groups[0].head).toBe('On the Mill');
    expect(sw.groups[0].offers.every((o) => o.holder.id === mill.id && o.other.id === harbour.id)).toBe(true);
  });
  it('Construct with Location: nine offers, past six, so a filter', () => {
    const s = offerSheet(input(lamp, harbour));
    expect(s.groups.flatMap((g) => g.offers)).toHaveLength(9);
    expect(s.filter).toBe(true);
  });
  it('each offer reads its phrase from its holder’s end, else its label lowercased, with the standard’s description', () => {
    const s = offerSheet(input(ada, harbour));
    const birth = s.groups[0].offers.find((o) => o.field === 'birthplace')!;
    expect(birth.text).toBe('born at');
    expect(birth.description).toBeTruthy();
    const founders = s.groups[1].offers.find((o) => o.field === 'founders')!;
    expect(founders.text).toBe('founded by');
    expect(founders.kind).toBe('multi_link');
  });
  it('one list never mixes cases: Location with Location reads all lowercase', () => {
    const s = offerSheet(input(harbour, mill));
    const texts = s.groups[0].offers.map((o) => o.text);
    expect(texts).toEqual(['part of', 'rival of', 'partner of', 'sends extracted goods to', 'sends industry goods to']);
    expect(texts.every((t) => t === t.toLowerCase())).toBe(true);
  });
  it('two fields of one holder that read alike each say their field; a card and a line keep the words alone', () => {
    const cat: End = { id: 'c-cat', type: 'creature', name: 'the Cat' };
    const leap: End = { id: 'l-leap', type: 'ability', name: 'Leap' };
    const texts = offerSheet(input(cat, leap)).groups.flatMap((g) => g.offers.map((o) => `${o.field}: ${o.text}`));
    expect(texts).toContain('abilities: can use (abilities)');
    expect(texts).toContain('actions: can use (actions)');
    expect(linkWords('the Cat', 'creature', 'actions', 'Leap')).toBe('the Cat: can use Leap');
    expect(linePhrase(cat, leap, [{ source: cat.id, field: 'actions', target: leap.id }])?.text).toBe('can use');
  });
  it('no list has two offers of one holder with the same words, whatever the two types', () => {
    for (const a of ELEMENT_TYPES) for (const b of ELEMENT_TYPES) {
      for (const g of offerSheet(input({ id: 'a', type: a, name: 'A' }, { id: 'b', type: b, name: 'B' })).groups) expect(new Set(g.offers.map((o) => o.text)).size, `${a} ${b}`).toBe(g.offers.length);
    }
  });
});

describe('the Selected card says a link as Link to offers it', () => {
  it('from the end that holds the field: the phrase, else the label lowercased', () => {
    expect(linkWords('Drip Plaza', 'location', 'parent_location', 'Puddleton')).toBe('Drip Plaza: part of Puddleton');
    expect(linkWords('Ada', 'character', 'rivals', 'Ben')).toBe('Ada: rival of Ben');
    expect(linkWords('Ada', 'character', 'birthplace', 'the Harbour')).toBe('Ada: born at the Harbour');
  });
  it('the same words as the offer for the same holder and field, never "names B as its"', () => {
    for (const [type, field] of [['location', 'extraction_markets'], ['character', 'friends'], ['location', 'parent_location']]) {
      const said = linkWords('A', type, field, 'B');
      expect(said).toBe(`A: ${offerText(type, field)} B`);
      expect(said).not.toMatch(/names|as its/);
    }
  });
  it('a holder of no known type reads the label lowercased', () => {
    expect(linkWords('A', null, 'parent_location', 'B')).toBe('A: parent location B');
  });
});

describe('the marks on an offer', () => {
  it('already linked: a list that holds the other, a single link that names it', () => {
    const rows: Record<string, Row> = { [ada.id]: { id: ada.id, name: 'Ada', birthplace: harbour.id }, [harbour.id]: { id: harbour.id, name: 'the Harbour', founders: [ada.id] } };
    const offers = offerSheet(input(ada, harbour, rows)).groups.flatMap((g) => g.offers);
    expect(offers.find((o) => o.field === 'birthplace')!.linked).toBe(true);
    expect(offers.find((o) => o.field === 'founders')!.linked).toBe(true);
    expect(offers.find((o) => o.field === 'location')!.linked).toBe(false);
    expect(holdsLink(rows[harbour.id], 'founders', 'multi_link', ada.id)).toBe(true);
    expect(holdsLink({ id: 'x', founders: [{ id: ada.id }] }, 'founders', 'multi_link', ada.id)).toBe(true);
  });
  it('a single link that names another: the replace words, with its name, or without it when the store lacks it', () => {
    const rows: Record<string, Row> = { [ada.id]: { id: ada.id, name: 'Ada', birthplace: mill.id, location: 'gone-id' }, [mill.id]: { id: mill.id, name: 'the Mill' } };
    const offers = offerSheet(input(ada, harbour, rows)).groups.flatMap((g) => g.offers);
    expect(offers.find((o) => o.field === 'birthplace')!.replaces).toBe('Ada’s birthplace is the Mill now: choosing this replaces it.');
    expect(offers.find((o) => o.field === 'location')!.replaces).toBe('Ada’s location names another element now: choosing this replaces it.');
  });
  it('a proposed target is marked', () => {
    const rows: Record<string, Row> = { [harbour.id]: { id: harbour.id, name: 'the Harbour', x_review_proposed: { by: 'mem-seat' } } };
    const offers = offerSheet(input(ada, harbour, rows)).groups.flatMap((g) => g.offers);
    expect(offers.filter((o) => o.holder.id === ada.id).every((o) => o.proposed)).toBe(true);
    expect(offers.filter((o) => o.holder.id === harbour.id).every((o) => !o.proposed)).toBe(true);
  });
  it('one act per element: an offer whose holder saves is off with words, the others are not', () => {
    const offers = offerSheet(input(ada, harbour, {}, [harbour.id])).groups.flatMap((g) => g.offers);
    expect(offers.find((o) => o.field === 'founders')!.busy).toBe(busyWords('the Harbour'));
    expect(busyWords('the Harbour')).toBe('A change to the Harbour is still saving. Link it when it is saved.');
    expect(offers.filter((o) => o.holder.id === ada.id).every((o) => o.busy === null)).toBe(true);
  });
});

describe('Link to…’s list', () => {
  it('leaves out every Pin of the starting element, a second one included, and elements whose body is not held', () => {
    const ends: Record<string, End> = { [ada.id]: ada, [harbour.id]: harbour, [mill.id]: mill };
    const got = linkTargets(ada.id, [ada.id, harbour.id, ada.id, mill.id, 'no-body'], (el) => ends[el] ?? null);
    expect(got.map((e) => e.id)).toEqual([harbour.id, mill.id]);
  });
});

describe('when no field fits', () => {
  it('the Relation’s lists are read from the schema, for both types', () => {
    expect(relationListFor('character')).toBe('characters');
    expect(relationListFor('creature')).toBe('creatures');
    const creature: End = { id: 'c-cat', type: 'creature', name: 'the Cat' };
    expect(linkFields('character', 'creature')).toEqual([]);
    expect(relationPlan(ada, creature)).toEqual({ lists: { characters: [ada.id], creatures: [creature.id] } });
    expect(noneFor(ada, creature).words).toBe('A Character and a Creature share no link.');
  });
  it('one type twice: both ids into the one list, in order', () => {
    const f1: End = { id: 'f1', type: 'family', name: 'the Reeds' };
    const f2: End = { id: 'f2', type: 'family', name: 'the Moss' };
    expect(linkFields('family', 'family')).toEqual([]);
    expect(relationPlan(f1, f2)).toEqual({ lists: { families: ['f1', 'f2'] } });
    expect(noneFor(f1, f2).words).toBe('Two families share no link.');
  });
  it('none where the Relation has no list for one of them: Law with Species', () => {
    const law: End = { id: 'l1', type: 'law', name: 'the Tithe' };
    const sp: End = { id: 's1', type: 'species', name: 'Otters' };
    expect(linkFields('law', 'species')).toEqual([]);
    expect(relationListFor('law')).toBeNull();
    expect(noneFor(law, sp)).toEqual({ words: 'A Law and a Species cannot be linked here.', relation: null });
    expect(noneFor({ id: 'ab', type: 'ability', name: 'Flight' }, sp).words).toMatch(/^An Ability and a Species/);
  });
});

describe('a drawn line’s phrase', () => {
  it('its first link in linkFields order, a the end whose id sorts first, at that phrase’s side, with "and N more"', () => {
    const one = linePhrase(ada, harbour, [{ source: ada.id, field: 'birthplace', target: harbour.id }]);
    expect(one).toEqual({ text: 'born at', at: 'a' });
    const two = linePhrase(ada, harbour, [
      { source: harbour.id, field: 'founders', target: ada.id },
      { source: ada.id, field: 'birthplace', target: harbour.id },
    ]);
    expect(two?.text).toBe('born at and 1 more');
    // a sorts first by id: the Harbour's id is after Ada's, so a Location-first line reads the same.
    const swapped = linePhrase(harbour, ada, [{ source: ada.id, field: 'birthplace', target: harbour.id }]);
    expect(swapped).toEqual({ text: 'born at', at: 'b' });
  });
});
