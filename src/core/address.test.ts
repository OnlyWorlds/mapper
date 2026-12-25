import { describe, expect, it } from 'vitest';
import { AddressWriter, backPlace, formatAddress, fromAddress, parseAddress, type HistoryLike, type Timers } from './address';

class FakeHistory implements HistoryLike {
  entries: { state: unknown; url: string }[];
  i = 0;
  constructor(url: string) {
    this.entries = [{ state: null, url }];
  }
  get state() {
    return this.entries[this.i].state;
  }
  get url() {
    return this.entries[this.i].url;
  }
  pushState(state: unknown, _u: string, url?: string | URL | null) {
    this.entries = this.entries.slice(0, this.i + 1);
    this.entries.push({ state, url: String(url) });
    this.i++;
  }
  replaceState(state: unknown, _u: string, url?: string | URL | null) {
    this.entries[this.i] = { state, url: String(url ?? this.url) };
  }
  back() {
    this.i = Math.max(0, this.i - 1);
  }
}

class FakeTimers implements Timers {
  queue: { fn: () => void; at: number; id: number }[] = [];
  n = 0;
  t = 0;
  now() {
    return this.t;
  }
  set(fn: () => void, ms: number) {
    const id = ++this.n;
    this.queue.push({ fn, at: this.t + ms, id });
    return id;
  }
  /** Move the clock on, running what falls due. */
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      const due = this.queue.filter((q) => q.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.t = due.at;
      this.queue = this.queue.filter((q) => q !== due);
      due.fn();
    }
    this.t = end;
  }
  clear(h: unknown) {
    this.queue = this.queue.filter((t) => t.id !== h);
  }
  flush() {
    const q = this.queue;
    this.queue = [];
    for (const t of q) t.fn();
  }
}

const W = '0695db52-5433-7332-8000-db7fe10da375';
const M1 = '01a1206b-efde-7a5c-8956-d0b871776154';
const M2 = '069620b8-a566-7850-8000-2afcac2701e5';

function setup(url = `?world=${W}`) {
  const h = new FakeHistory(url);
  const t = new FakeTimers();
  const w = new AddressWriter(h, () => h.url, t);
  return { h, t, w };
}

describe('the address', () => {
  it('reads and writes its words', () => {
    const a = parseAddress(`?world=${W}&type=Location&element=${M1}&map=${M2}&at=10,20,300&measure=1`);
    expect(a).toEqual({ world: W, type: 'location', element: M1, map: M2, at: { x: 10, y: 20, span: 300 }, measure: true, view: null, layout: null, sort: null });
    expect(formatAddress(a)).toBe(`?world=${W}&type=location&element=${M1}&map=${M2}&at=10,20,300&measure=1`);
  });
  it('reads view=flat and nothing else as a view', () => {
    expect(parseAddress(`?world=${W}&map=${M1}&view=flat`).view).toBe('flat');
    expect(parseAddress(`?world=${W}&map=${M1}&view=3d`).view).toBeNull();
    expect(formatAddress(parseAddress(`?world=${W}&map=${M1}&view=flat&at=1,2,3`))).toBe(`?world=${W}&map=${M1}&view=flat&at=1,2,3`);
  });
  it('reads and writes layout=by-links-3d only on a world with no map, element or type, and never an at beside it', () => {
    const a = parseAddress(`?world=${W}&layout=by-links-3d`);
    expect(a.layout).toBe('by-links-3d');
    expect(formatAddress(a)).toBe(`?world=${W}&layout=by-links-3d`);
    expect(formatAddress(parseAddress(`?world=${W}&layout=by-links-3d&view=flat&measure=1`))).toBe(`?world=${W}&layout=by-links-3d&view=flat&measure=1`);
    const at = parseAddress(`?world=${W}&layout=by-links-3d&at=1,2,3`);
    expect(at.at).toBeNull();
    expect(formatAddress({ ...at, at: { x: 1, y: 2, span: 3 } })).toBe(`?world=${W}&layout=by-links-3d`);
    for (const q of [`?layout=by-links-3d`, `?world=${W}&map=${M1}&layout=by-links-3d`, `?world=${W}&type=location&element=${M1}&layout=by-links-3d`, `?world=${W}&element=${M1}&layout=by-links-3d`, `?world=${W}&layout=by-kind`, `?world=${W}&layout=BY-LINKS-3D`]) {
      expect(parseAddress(q).layout).toBeNull();
    }
    expect(formatAddress({ world: W, type: null, element: null, map: M1, at: null, measure: false, layout: 'by-links-3d' })).toBe(`?world=${W}&map=${M1}`);
    expect(parseAddress(`?world=${W}&map=${M1}&layout=by-links-3d&at=1,2,3`).at).toEqual({ x: 1, y: 2, span: 3 });
  });
  it('drops an at it cannot read', () => {
    expect(parseAddress('?at=1,2').at).toBeNull();
    expect(parseAddress('?at=1,2,0').at).toBeNull();
    expect(parseAddress('?at=a,b,c').at).toBeNull();
  });
});

describe('the home’s sort in the address', () => {
  it('reads and writes sort=maps only on the home, and nothing else as a sort', () => {
    expect(parseAddress('?sort=maps').sort).toBe('maps');
    expect(formatAddress(parseAddress('?sort=maps'))).toBe('?sort=maps');
    for (const q of ['?sort=az', '?sort=MAPS', `?world=${W}&sort=maps`, '']) expect(parseAddress(q).sort).toBeNull();
    expect(formatAddress({ ...parseAddress('?sort=maps'), world: W })).toBe(`?world=${W}`);
  });

  it('a press on the sort replaces the home’s entry, so Back from a world returns to the same order', () => {
    const h = new FakeHistory('?');
    const w = new AddressWriter(h, () => h.url);
    w.setSort('maps');
    expect(h.entries).toHaveLength(1);
    expect(h.url).toBe('?sort=maps');
    w.push({ ...w.current(), world: W, sort: null });
    expect(h.url).toBe(`?world=${W}`);
    h.back();
    expect(parseAddress(h.url).sort).toBe('maps');
    w.setSort(null);
    expect(h.url).toBe('?');
    // On a world's page the sort writes nothing.
    const g = new FakeHistory(`?world=${W}`);
    new AddressWriter(g, () => g.url).setSort('maps');
    expect(g.url).toBe(`?world=${W}`);
  });
});

describe('a world page’s place, carried on the entry its press opens', () => {
  const place = { open: ['maps'], row: M1, y: 4781, top: 200, draw: false };
  it('rides on the pushed entry, not in the address, and is read only for its own world', () => {
    const h = new FakeHistory(`?world=${W}`);
    const w = new AddressWriter(h, () => h.url);
    w.push({ ...w.current(), map: M1 }, M1, { world: W, place });
    expect(h.url).toBe(`?world=${W}&map=${M1}`);
    const left = w.state();
    expect(backPlace(left, W)).toEqual(place);
    expect(backPlace(left, 'another world')).toBeNull();
    // The entry left behind carries nothing: a visit from the home or a reload finds no place there.
    h.back();
    expect(backPlace(w.state(), W)).toBeNull();
  });

  it('stays on the map entry through its own replaces (Flat, a camera, a marked map)', () => {
    const h = new FakeHistory(`?world=${W}`);
    const w = new AddressWriter(h, () => h.url);
    w.push({ ...w.current(), map: M1 }, M1, { world: W, place });
    w.setView(M1, true);
    w.markShown(M1);
    expect(backPlace(w.state(), W)).toEqual(place);
  });

  it('reads a malformed place as none', () => {
    expect(backPlace({ mapper: 1, map: null, depth: 1, back: { world: W, place: { open: 'maps', row: 3, y: 'x' } } }, W)).toBeNull();
    expect(backPlace({ mapper: 1, map: null, depth: 1, back: { world: W, place: { open: ['maps', 7], row: 3, y: 10 } } }, W)).toEqual({ open: ['maps'], row: null, y: 10, top: null, draw: false });
    expect(backPlace(null, W)).toBeNull();
  });
});

describe('the address a press left, for the back control to name', () => {
  it('rides on the pushed entry, kept through its own replaces, and parsed as an address', () => {
    const h = new FakeHistory(`?world=${W}`);
    const w = new AddressWriter(h, () => h.url);
    expect(fromAddress(w.state())).toBeNull();
    w.push({ ...w.current(), map: M1 }, M1);
    expect(fromAddress(w.state())).toMatchObject({ world: W, map: null, element: null });
    w.setView(M1, true);
    w.markShown(M1);
    expect(fromAddress(w.state())).toMatchObject({ world: W, map: null });
    w.push({ ...w.current(), map: null, world: null });
    expect(fromAddress(w.state())).toMatchObject({ world: W, map: M1 });
  });

  it('reads a state that is not a string as none', () => {
    expect(fromAddress({ mapper: 1, map: null, depth: 1, from: 7 as unknown as string })).toBeNull();
    expect(fromAddress(null)).toBeNull();
  });
});

describe('the address writer', () => {
  it('pushes a Map on a press, so Back returns to the list', () => {
    const { h, w } = setup();
    w.push({ ...w.current(), map: M1 });
    expect(h.entries).toHaveLength(2);
    expect(h.url).toBe(`?world=${W}&map=${M1}`);
    expect(w.depth()).toBe(1);
    h.back();
    expect(parseAddress(h.url).map).toBeNull();
  });

  it('writes at only at a gesture end, by replace, on the entry that shows its Map', () => {
    const { h, w } = setup(`?world=${W}&map=${M1}`);
    w.gestureEnded(M1, { x: 5, y: 6, span: 700 });
    expect(h.entries).toHaveLength(1);
    expect(h.url).toBe(`?world=${W}&map=${M1}&at=5,6,700`);
    expect(w.log).toEqual([{ how: 'replace', url: `?world=${W}&map=${M1}&at=5,6,700` }]);
  });

  it('never writes a camera onto an entry that shows another Map', () => {
    const { h, w } = setup(`?world=${W}&map=${M1}`);
    w.gestureEnded(M2, { x: 5, y: 6, span: 700 });
    expect(h.url).toBe(`?world=${W}&map=${M1}`);
  });

  it('cancels a pending at when a press writes the address', () => {
    const { h, w, t } = setup(`?world=${W}&map=${M1}`);
    w.gestureEnded(M1, { x: 1, y: 2, span: 3 }, 300);
    expect(w.hasPending).toBe(true);
    w.push({ ...w.current(), map: M2 });
    expect(w.hasPending).toBe(false);
    t.flush();
    expect(h.url).toBe(`?world=${W}&map=${M2}`);
    h.back();
    expect(h.url).toBe(`?world=${W}&map=${M1}`);
  });

  it('a pending at that fires after its Map was left writes nothing', () => {
    const { h, w, t } = setup(`?world=${W}&map=${M1}`);
    w.gestureEnded(M1, { x: 1, y: 2, span: 3 }, 300);
    // Back or a link left the entry without a press through the writer.
    h.pushState({ mapper: 1, map: M2, depth: 1 }, '', `?world=${W}&map=${M2}`);
    t.flush();
    expect(h.url).toBe(`?world=${W}&map=${M2}`);
  });

  it('Flat writes view=flat by replace and drops at; 3D drops view; a gesture on flat keeps view', () => {
    const { h, w, t } = setup(`?world=${W}&map=${M1}&at=1,2,3`);
    w.gestureEnded(M1, { x: 4, y: 5, span: 6 }, 300);
    w.setView(M1, true);
    expect(w.hasPending).toBe(false);
    t.flush();
    expect(h.entries).toHaveLength(1);
    expect(h.url).toBe(`?world=${W}&map=${M1}&view=flat`);
    w.gestureEnded(M1, { x: 7, y: 8, span: 9 });
    expect(h.url).toBe(`?world=${W}&map=${M1}&view=flat&at=7,8,9`);
    w.setView(M1, false);
    expect(h.url).toBe(`?world=${W}&map=${M1}`);
  });

  it('markShown keeps view=flat; a press that opens another Map drops it', () => {
    const el = `?world=${W}&type=location&element=${M2}&view=flat`;
    const { h, w } = setup(el);
    w.markShown(M1);
    expect(h.url).toBe(el);
    w.push({ ...w.current(), map: M2, view: null });
    expect(h.url).toBe(`?world=${W}&type=location&element=${M2}&map=${M2}`);
    // A press built from the old address without naming view (the app's go) drops it too.
    const { h: h2, w: w2 } = setup(`?world=${W}&map=${M1}&view=flat`);
    w2.push({ world: W, map: M2, element: null, type: null, at: null, measure: false });
    expect(h2.url).toBe(`?world=${W}&map=${M2}`);
  });

  it('Flat on the element view names the Map it shows; on an entry showing another Map it writes nothing', () => {
    const el = `?world=${W}&type=location&element=${M2}`;
    const { h, w } = setup(el);
    w.markShown(M1);
    w.setView(M1, true);
    expect(h.url).toBe(`?world=${W}&type=location&element=${M2}&map=${M1}&view=flat`);
    w.setView(M2, false);
    expect(h.url).toBe(`?world=${W}&type=location&element=${M2}&map=${M1}&view=flat`);
  });

  it('marks the element view first Map without writing it, and takes its at', () => {
    const el = `?world=${W}&type=location&element=${M2}`;
    const { h, w } = setup(el);
    w.markShown(M1);
    expect(h.entries).toHaveLength(1);
    expect(h.url).toBe(el);
    expect(w.shownMap()).toBe(M1);
    // The write names the Map it shows, so a reload opens the same Map whatever the tab held.
    w.gestureEnded(M1, { x: 9, y: 9, span: 99 });
    expect(h.url).toBe(`?world=${W}&type=location&element=${M2}&map=${M1}&at=9,9,99`);
    expect(parseAddress(h.url).map).toBe(M1);
  });

  it('meters at writes: a held key or a run of presses never nears an engine limit, and the last camera lands', () => {
    const { h, w, t } = setup(`?world=${W}&map=${M1}`);
    let writes = 0;
    const real = h.replaceState.bind(h);
    h.replaceState = (s, u, url) => {
      writes++;
      real(s, u, url);
    };
    // 300 gesture ends, 20 ms apart (a held arrow key's repeat), each with no idle delay: 6 s.
    for (let i = 0; i < 300; i++) {
      w.gestureEnded(M1, { x: i, y: 0, span: 100 });
      t.advance(20);
    }
    t.advance(2000);
    // At most the burst and four a second over the 6 s, and far under WebKit's 100 in 10 s.
    expect(writes).toBeLessThanOrEqual(10 + 6 * 4 + 2);
    expect(parseAddress(h.url).at).toEqual({ x: 299, y: 0, span: 100 });
  });

  it('drops a write the engine refuses, never throws', () => {
    const { h, w } = setup(`?world=${W}&map=${M1}`);
    h.replaceState = () => {
      throw new DOMException('Attempt to use history.replaceState() more than 100 times per 10 seconds', 'SecurityError');
    };
    expect(() => w.gestureEnded(M1, { x: 1, y: 2, span: 3 })).not.toThrow();
    expect(w.log).toHaveLength(0);
    expect(() => w.markShown(M2)).not.toThrow();
  });

  it('on the layout page: pushed and Back-able; Flat keeps layout and never names a map; no camera is written', () => {
    const { h, t, w } = setup();
    w.push({ ...w.current(), layout: 'by-links-3d' }, null);
    expect(h.url).toBe(`?world=${W}&layout=by-links-3d`);
    expect(w.depth()).toBe(1);
    w.setView('by-links-3d', true);
    expect(h.url).toBe(`?world=${W}&layout=by-links-3d&view=flat`);
    expect(w.shownMap()).toBeNull();
    w.gestureEnded('by-links-3d', { x: 5, y: 6, span: 700 });
    w.gestureEnded('by-links-3d', { x: 5, y: 6, span: 700 }, 300);
    t.advance(1000);
    expect(h.url).toBe(`?world=${W}&layout=by-links-3d&view=flat`);
    w.setView('by-links-3d', false);
    expect(h.url).toBe(`?world=${W}&layout=by-links-3d`);
    w.markShown(null);
    expect(h.url).toBe(`?world=${W}&layout=by-links-3d`);
    expect(h.entries.map((e) => e.url).join(' ')).not.toContain('map=');
    h.back();
    expect(parseAddress(h.url).layout).toBeNull();
  });

  it('a camera write pending from a Map does not land once the entry is the layout page', () => {
    const { h, t, w } = setup(`?world=${W}&map=${M1}`);
    w.gestureEnded(M1, { x: 5, y: 6, span: 700 }, 300);
    h.replaceState(h.state, '', `?world=${W}&layout=by-links-3d`);
    t.advance(1000);
    expect(h.url).toBe(`?world=${W}&layout=by-links-3d`);
  });

  it('never carries at into a pushed entry', () => {
    const { h, w } = setup(`?world=${W}&map=${M1}&at=1,1,1`);
    w.push({ ...w.current(), map: M2, at: null });
    expect(h.url).toBe(`?world=${W}&map=${M2}`);
  });

  it('a map on this computer and the page one starts on have addresses of their own', () => {
    const at = (s: string) => parseAddress(s);
    expect(at(`?draft=${M1}&save=1&sort=maps`)).toMatchObject({ world: null, draft: M1, save: true, sort: null });
    expect(formatAddress(at(`?draft=${M1}&save=1`))).toBe(`?draft=${M1}&save=1`);
    expect(at(`?world=${W}&draft=${M1}`).draft).toBeUndefined();
    expect(at('?new=picture')).toMatchObject({ world: null, fresh: 'picture', location: null, parent: null });
    const fresh = `?world=${W}&new=picture&location=${M2}&in=${M1}`;
    expect(at(fresh)).toMatchObject({ fresh: 'picture', location: M2, parent: M1 });
    expect(formatAddress(at(fresh))).toBe(fresh);
    expect(at(`?world=${W}&map=${M1}&new=picture`).fresh).toBeUndefined();
  });

  it('an entry becomes another address in its place, and writes no camera while its map is on this computer', () => {
    const { h, w } = setup(`?world=${W}`);
    w.push({ ...w.current(), fresh: 'picture' }, null);
    const n = h.entries.length;
    w.become({ ...parseAddress(''), draft: M1 });
    expect([h.url, h.entries.length, w.depth(), w.shownMap()]).toEqual([`?draft=${M1}`, n, 1, null]);
    w.gestureEnded(M1, { x: 1, y: 2, span: 3 });
    expect(h.url).toBe(`?draft=${M1}`);
    w.become({ ...parseAddress(''), world: W, map: M1 });
    expect([h.url, h.entries.length, w.depth(), w.shownMap(), fromAddress(w.state())?.world]).toEqual([`?world=${W}&map=${M1}`, n, 1, M1, W]);
    w.gestureEnded(M1, { x: 1, y: 2, span: 3 });
    expect(h.url).toBe(`?world=${W}&map=${M1}&at=1,2,3`);
  });
});

describe('a page that begins on this entry', () => {
  it('is another address with nothing before it to go back to, and the entries before it stay the browser’s', () => {
    const h = new FakeHistory(`?world=${W}`);
    const w = new AddressWriter(h, () => h.url, new FakeTimers());
    w.push({ ...parseAddress(`?world=${W}`), map: M1 });
    expect(w.depth()).toBe(1);
    w.restart({ ...parseAddress(`?world=${W}`), map: M2 });
    expect([h.entries.length, w.depth(), w.shownMap(), w.current().map, fromAddress(w.state())]).toEqual([2, 0, M2, M2, null]);
  });
});
