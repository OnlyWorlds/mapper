import { describe, expect, it } from 'vitest';
import { addPin, addSketch, addZone, newDraft, setSketchType, summaryOf, type Draft } from './draft';
import { STORE_WORDS } from '../net/drafts';
import * as WORDS from './draft-words';
import { barWords, changedWords, deleteHereAsk, draftLeaveWords, forgetsWords, gaveUpWords, giveUpWords, LAST_CHANGE_LINE, leftAsTheyAre, letGoAsk, letGoHint, mayBeMade, nameOfFile, NOT_YOURS, ofWorldWords, onItWords, reopenAsk, SIGN_IN_LOSES, SIGN_IN_TO_SAVE, standsWords, stepWords, TAB_KEY_LINE, willWriteWords } from './draft-words';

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

describe('the words of a map in this browser', () => {
  it('say how long a browser keeps the first map: Safari’s seven days in Safari alone', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
    const other = 'A private window forgets this map when you close it. Save to my world keeps it.';
    expect(forgetsWords(`${mac} Version/18.1 Safari/605.1.15`)).toBe('Safari forgets this map after seven days without a visit here, a private window when you close it. Save to my world keeps it.');
    for (const ua of [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0',
      `${mac} CriOS/142.0.0.0 Mobile/15E148 Safari/604.1`,
      '',
    ]) expect(forgetsWords(ua), ua).toBe(other);
  });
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
    // What the page cannot know it does not deny: a note may be lost where the browser is full.
    expect(standsWords(d)).toBe('Nothing of this map is known to be in Sikelia.');
    expect(standsWords(save({}))).toBe('Not saved yet: only the picture is known to have been sent to Sikelia.');
    expect(standsWords(save(sent('zone')))).toMatch(/^Part of this map may be in Sikelia already/);
    const long = { ...save(sent('map')), world: { ...world, name: 'The Long Reach of the Quiet Sea, before the flood' } };
    expect(standsWords(long)).toMatch(/^Part of this map may be in the world already/);
    expect(giveUpWords(long)).toMatch(/its picture out of the world\./);
    expect([barWords(d), barWords(save({})), barWords(save(sent('map')))]).toEqual(['Only in this browser', 'Only in this browser', 'Half saved in Sikelia']);
    // With no way in, neither press is there to be named.
    expect(standsWords(save(sent('map')), false)).toBe('Part of this map may be in Sikelia already.');
  });

  it('say of a map the browser keeps nothing of that it is in this tab, and nowhere that it is kept', () => {
    const d = start();
    expect(barWords(d, true)).toBe('Only in this tab');
    for (const s of [TAB_KEY_LINE, SIGN_IN_LOSES, giveUpWords(d, true), gaveUpWords(d, null, true), letGoAsk(d, true)]) expect(s).not.toMatch(/this browser|stays in this b/);
    for (const s of [SIGN_IN_TO_SAVE, giveUpWords(d), gaveUpWords(d, null), letGoAsk(d)]) expect(s).toMatch(/in this browser/);
  });

  it('promise nowhere that a map is kept on a computer', () => {
    const said = [...Object.values(WORDS), ...Object.values(STORE_WORDS)].filter((w): w is string => typeof w === 'string');
    expect(said.length).toBeGreaterThan(30);
    expect(said.filter((w) => /this computer/i.test(w))).toEqual([]);
  });

  it('ask before the map is opened again only when something made here goes, and name it', () => {
    expect(reopenAsk({ drawing: null, lost: [], typed: false })).toBeNull();
    expect(reopenAsk({ drawing: null, lost: ['drawing The Fen'], typed: false })).toBe('The other tab does not have what you did here: drawing The Fen. Opening the map again drops it.');
    expect(reopenAsk({ drawing: 'A.', lost: ['a', 'b', 'c', 'd', 'e'], typed: true })).toBe('A. The other tab does not have what you did here: a, b, c, 2 more and what you were typing. Opening the map again drops it.');
    expect(reopenAsk({ drawing: null, lost: [], typed: true })).toBe('The other tab does not have what you did here: what you were typing. Opening the map again drops it.');
  });

  it('say before a world is let go what is kept, then what stays there, then what the map loses', () => {
    const d = full();
    expect(letGoAsk(start())).toBe('Let go of Sikelia? The map stays in this browser and can go to another world.');
    const save = { world: world.id, picture: { sent: true, url: null }, sent: {} };
    expect(letGoAsk({ ...d, save })).toBe('Let go of Sikelia? The map stays in this browser and can go to another world. What was already sent stays in Sikelia and can’t be taken out from here. Ada becomes a sketch element.');
    const long = 'The Long Reach of the Quiet Sea, before the flood';
    expect(letGoAsk({ ...start({ ...world, name: long }), save })).toBe(`Let go of ${long}? The map stays in this browser and can go to another world. What was already sent stays in this world and can’t be taken out from here.`);
    expect([letGoHint(d), letGoHint(start({ ...world, name: long }))]).toEqual(['Can’t get back in? Let go of Sikelia, and the map can go to another world.', 'Can’t get back in? Let go of this world, and the map can go to another world.']);
  });

  it('name an element while the page holds its name, and else say its type; the rest are counted; of a private world, that the name goes', () => {
    const saidOf = (hidden: boolean, on: [type: string, name: string | null][]) => letGoAsk(on.reduce((d, [type, name], i) => addPin(d, { id: ADA.slice(0, -1) + i, type, name }, 1, 1).draft, start({ ...world, private: hidden }))).split('another world. ')[1];
    const said = (...on: [type: string, name: string | null][]) => saidOf(false, on);
    expect(saidOf(true, [['character', 'Ada']])).toBe('Ada becomes a sketch element, named by its type.');
    expect(saidOf(true, [['character', null]])).toBe('The Character becomes a sketch element.');
    expect(saidOf(true, [['character', 'Ada'], ['location', 'Coast']])).toBe('Ada and 1 other become sketch elements, named by their types.');
    expect(said(['character', 'Ada'])).toBe('Ada becomes a sketch element.');
    expect(said(['character', 'Ada'], ['location', 'Coast'])).toBe('Ada and 1 other become sketch elements.');
    expect(said(['character', 'Ada'], ['location', 'Coast'], ['event', null])).toBe('Ada and 2 others become sketch elements.');
    expect(said(['character', null])).toBe('The Character becomes a sketch element.');
    expect(said(['character', null], ['location', null], ['location', null])).toBe('The Character and 2 others become sketch elements.');
    expect(said(['character', null], ['location', 'Coast'])).toBe('Coast and 1 other become sketch elements.');
    const unknown = { ...start({ ...world, name: null as never, private: true }) };
    expect([letGoAsk(unknown), letGoHint(unknown), NOT_YOURS(null)]).toEqual(['Let go of this world? The map stays in this browser and can go to another world.', 'Can’t get back in? Let go of this world, and the map can go to another world.', 'This map belongs to a world you can’t save in now. Sign in as its owner or a co-builder, or use its key.']);
  });

  it('name a new world that may have been made under another name', () => {
    expect([mayBeMade([]), mayBeMade(['Marshland']), mayBeMade(['A', 'B'])]).toEqual([null, 'A world called Marshland may have been made too.', 'Worlds called A and B may have been made too.']);
  });

  it('say what leaving loses, and nothing when it is all kept', () => {
    expect(draftLeaveWords({ drawing: null, kept: true, saving: false })).toBeNull();
    expect(draftLeaveWords({ drawing: 'A.', kept: false, saving: true })).toBe('A. The map is still being saved. That goes on only while this tab is open. This map is only in this tab. If you leave this page now, it is lost.');
    // Behind another tab the map itself is kept, as that tab has it: only what was done here goes.
    expect(draftLeaveWords({ drawing: null, kept: false, saving: false, behind: true })).toBe(LAST_CHANGE_LINE);
  });

  it('say when a map was changed, and what a delete here leaves', () => {
    const now = new Date(2026, 11, 23, 20, 0).getTime();
    expect([new Date(2026, 11, 23, 9, 5), new Date(2026, 11, 2, 23, 59), new Date(2025, 0, 1, 0, 0)].map((t) => changedWords(t.getTime(), now))).toEqual(['Changed today at 09:05', 'Changed 2 December at 23:59', 'Changed 1 January 2025 at 00:00']);
    const s = summaryOf(start());
    expect(deleteHereAsk(s)).toBe('Delete “Coast” from this browser? It is in no world, so it cannot be brought back.');
    expect(deleteHereAsk({ ...s, halfSaved: true })).toMatch(/What was saved of it in Sikelia stays there/);
    expect(deleteHereAsk({ ...s, saved: true })).toBe('Delete this copy of “Coast”? The map in Sikelia stays.');
    expect([ofWorldWords(s), ofWorldWords({ ...s, world: null }), ofWorldWords({ ...s, world: { ...world, name: null as never, private: true } })]).toEqual(['For Sikelia', null, 'For a world of yours']);
    expect([ofWorldWords({ ...s, saved: true }), ofWorldWords({ ...s, saved: true, world: { ...world, name: null as never, private: true } })]).toEqual(['Saved in Sikelia.', 'Saved in a world of yours.']);
    expect([ofWorldWords({ ...s, halfSaved: true }), ofWorldWords({ ...s, begun: true })]).toEqual(['Half saved in Sikelia. Open it to finish.', 'Not saved yet.']);
  });
});
