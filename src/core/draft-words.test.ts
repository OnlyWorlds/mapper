import { describe, expect, it } from 'vitest';
import { addPin, addSketch, addZone, newDraft, setSketchType, summaryOf, type Draft } from './draft';
import { barWords, changedWords, deleteHereAsk, draftLeaveWords, gaveUpWords, giveUpWords, leftAsTheyAre, nameOfFile, ofWorldWords, onItWords, standsWords, stepWords, willWriteWords } from './draft-words';

const world = { id: '0195e000-0000-7000-8000-000000000001', name: 'Sikelia', private: false };
const ADA = '0195e000-0000-7000-8000-000000000003';
const start = (w: typeof world | null = world): Draft => newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: 9 }, world: w });

function full(): Draft {
  let d = addPin(start(), { id: ADA, type: 'character', name: 'Ada' }, 1, 1).draft;
  for (const n of ['Mill', 'Inn', 'Guild']) d = addSketch(d, n, 9, 9).draft;
  d = setSketchType(setSketchType(setSketchType(d, d.sketches[0].id, 'location'), d.sketches[1].id, 'location'), d.sketches[2].id, 'institution');
  d = addZone(d, 'polygon', [[1, 1], [90, 1], [90, 90]]).draft;
  return addZone(d, 'line', [[1, 1], [9, 1]]).draft;
}

describe('the words of a map on this computer', () => {
  it('call a map as its file without the ending, and never by nothing', () => {
    expect(['Isle of Mist.png', 'Isle v2.final.webp', ' coast.JPEG ', 'no ending', '.png', '', 'A. Smith’s map'].map(nameOfFile)).toEqual(['Isle of Mist', 'Isle v2.final', 'coast', 'no ending', 'png', 'New map', 'A. Smith’s map']);
  });

  it('say what a save writes, each kind by its own name and capital', () => {
    expect(willWriteWords(full())).toBe('Save puts this Map into Sikelia, with 2 new Locations, 1 new Institution, 1 region, 1 line and 1 element the world already has.');
    expect(willWriteWords(start(null))).toBe('Save puts this Map into your world.');
    const one = addPin(start(), { id: ADA, type: 'character', name: 'Ada' }, 1, 1).draft;
    expect(willWriteWords(one)).toBe('Save puts this Map into Sikelia, with 1 element the world already has.');
    // One an earlier save left in the world is there already, and is not called new.
    const d = full();
    const left = { [d.sketches[0].element]: { world: world.id, type: 'location', body: {} } };
    expect(willWriteWords({ ...d, left })).toBe('Save puts this Map into Sikelia, with 1 new Location, 1 new Institution, 1 region, 1 line and 2 elements the world already has.');
  });

  it('never use the standard’s names for a map’s own rows, nor plead', () => {
    const d = full();
    const all = [willWriteWords(d), giveUpWords(d), standsWords(d), gaveUpWords(d, null), onItWords(d), leftAsTheyAre(2, 'Sikelia'), ...(['picture', 'rows', 'reading', 'putting right', 'taking out'] as const).map((at) => stepWords({ at, done: 1, of: 2 }))];
    for (const s of all) expect(s).not.toMatch(/\b(zone|marker|pin|road|failed|please)s?\b|!/i);
  });

  it('say where the map stands after a stop', () => {
    const d = start();
    const sent = (type: string) => ({ x: { type, body: {} } });
    const save = (s: object, url: string | null = null): Draft => ({ ...d, save: { world: world.id, picture: { sent: true, url }, sent: s as never } });
    expect(standsWords(d)).toBe('Nothing of this map is in Sikelia yet.');
    expect(standsWords(save({}))).toMatch(/^Only the picture was sent/);
    expect(standsWords(save(sent('zone')))).toMatch(/^Part of this map may be in Sikelia already/);
    const long = { ...save(sent('map')), world: { ...world, name: 'The Long Reach of the Quiet Sea, before the flood' } };
    expect(standsWords(long)).toMatch(/^Part of this map may be in the world already/);
    expect(giveUpWords(long)).toMatch(/its picture out of the world\./);
    expect([barWords(d), barWords(save(sent('map')))]).toEqual(['Only on this computer', 'Half saved in Sikelia']);
  });

  it('say what leaving loses, and nothing when it is all kept', () => {
    expect(draftLeaveWords({ drawing: null, kept: true, saving: false })).toBeNull();
    expect(draftLeaveWords({ drawing: 'A.', kept: false, saving: true })).toBe('A. The map is still being saved. That goes on only while this tab is open. This map is not kept on this computer: it goes when you leave this page.');
  });

  it('say when a map was changed, and what a delete here leaves', () => {
    const now = new Date(2026, 11, 23, 20, 0).getTime();
    expect([new Date(2026, 11, 23, 9, 5), new Date(2026, 11, 2, 23, 59), new Date(2025, 0, 1, 0, 0)].map((t) => changedWords(t.getTime(), now))).toEqual(['Changed today at 09:05', 'Changed 2 December at 23:59', 'Changed 1 January 2025 at 00:00']);
    const s = summaryOf(start());
    expect(deleteHereAsk(s)).toBe('Delete “Coast” from this computer? It is in no world, so it cannot be brought back.');
    expect(deleteHereAsk({ ...s, halfSaved: true })).toMatch(/What was saved of it in Sikelia stays there/);
    expect(deleteHereAsk({ ...s, saved: true })).toBe('Delete this copy of “Coast”? The map in Sikelia stays.');
    expect([ofWorldWords(s), ofWorldWords({ ...s, world: null }), ofWorldWords({ ...s, world: { ...world, name: null as never, private: true } })]).toEqual(['For Sikelia', null, 'For a world of yours']);
    expect([ofWorldWords({ ...s, saved: true }), ofWorldWords({ ...s, saved: true, world: { ...world, name: null as never, private: true } })]).toEqual(['Saved in Sikelia.', 'Saved in a world of yours.']);
  });
});
