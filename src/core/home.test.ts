import { describe, expect, it } from 'vitest';
import { DEMOS } from './demos';
import { accountOrder, countWords, homeOrder, mostMapsOrder, mostMapsWords, nameOrder, roleWords, rungOf, smallPicture, worldCount, type Sortable } from './home';
import { isId } from './rows';
import { id } from './fixture';
import type { Row } from './types';

const map = (n: number, name: string, extra: Partial<Row> = {}): Row => ({ id: id(n), type: 'map', name, ...extra });

describe('a world’s card on the home', () => {
  it('orders a world’s maps top maps first, then by hierarchy, then by name', () => {
    const rows = [
      map(10, 'Map of Abakainon', { parent_map: id(1), hierarchy: 1, image_url: 'https://media.example/a.webp' }),
      map(11, 'Harbour', { parent_map: { id: id(1) }, hierarchy: 2 }),
      map(2, 'Island: layout', { x_layout: { method: 'trail', settings: {} } }),
      map(12, 'Lost child', { parent_map: id(99) }),
      map(1, 'Island', { hierarchy: 0, image_url: 'https://media.example/i.webp' }),
      map(13, 'Map of Abolla', { parent_map: id(1), hierarchy: 1 }),
    ];
    // A parent this reader is not served makes a top map too.
    expect(homeOrder(rows).map((m) => m.name)).toEqual(['Island', 'Island: layout', 'Lost child', 'Map of Abakainon', 'Map of Abolla', 'Harbour']);
  });

  it('counts maps (pictures and plans) apart from layouts (flat and 3D)', () => {
    const rows = [
      map(1, 'A', { hierarchy: 0, image_url: 'https://media.onlyworlds.com/w/a.webp' }),
      map(2, 'B', { hierarchy: 1, image_url: 'https://media.onlyworlds.com/w/b.webp', x_layout: { method: 'trail', settings: {} } }),
      map(3, 'C', { hierarchy: 2, image_url: 'http://media.onlyworlds.com/w/c.webp' }),
      map(4, 'D', { x_layout: { method: 'trail', settings: {} }, depth: 500 }),
      map(5, 'E'),
    ];
    expect(worldCount(rows)).toEqual({ maps: 3, layouts: 2, cover: 'https://media.onlyworlds.com/w/a.webp' });
    expect(countWords(worldCount(rows))).toBe('3 maps · 2 layouts');
  });

  it('leads with the first pictured map in the home’s order; a layout’s picture or a plain http one is never the cover', () => {
    const rows = [
      map(1, 'Layout with a picture', { hierarchy: 0, image_url: 'https://media.onlyworlds.com/w/l.webp', x_layout: { method: 'trail', settings: {} } }),
      map(2, 'Plain http', { hierarchy: 1, image_url: 'http://media.onlyworlds.com/w/h.webp' }),
      map(3, 'Child picture', { parent_map: id(2), image_url: 'https://media.onlyworlds.com/w/c.webp' }),
      map(4, 'Second top picture', { hierarchy: 5, image_url: 'https://media.onlyworlds.com/w/s.webp' }),
    ];
    expect(worldCount(rows).cover).toBe('https://media.onlyworlds.com/w/s.webp');
    expect(worldCount([map(1, 'Plan')]).cover).toBeNull();
  });

  it('says what this reader can see, in one shape on every card', () => {
    expect(countWords({ maps: 1, layouts: 0 })).toBe('1 map · 0 layouts');
    expect(countWords({ maps: 0, layouts: 1 })).toBe('0 maps · 1 layout');
    expect(countWords({ maps: 1213, layouts: 2 })).toBe('1,213 maps · 2 layouts');
    // None in the same shape as any other card: it counts what this reader sees.
    expect(countWords({ maps: 0, layouts: 0 })).toBe('0 maps · 0 layouts');
    // A read cut short says so.
    expect(countWords({ maps: 3, layouts: 2, cut: true })).toBe('At least 3 maps · 2 layouts');
    expect(worldCount([map(1, 'A')], true).cut).toBe(true);
  });

  it('a row with no id is not counted', () => {
    expect(worldCount([{ id: 'x', name: 'bad' } as Row, map(1, 'good')])).toEqual({ maps: 1, layouts: 0, cover: null });
    expect(worldCount([])).toEqual({ maps: 0, layouts: 0, cover: null });
  });
});

describe('the home’s two orders', () => {
  const w = (n: number, name: string, count: Sortable['count']): Sortable => ({ id: id(n), name, count });

  it('A to Z as a person reads it: case and accents aside, numbers in number order, then the id', () => {
    expect(nameOrder([w(1, 'beta', null), w(2, 'Alpha', null), w(4, 'alpha', null), w(3, 'Zed', null)]).map((x) => `${x.name}${x.id.slice(-1)}`)).toEqual(['Alpha2', 'alpha4', 'beta1', 'Zed3']);
    expect(nameOrder([w(1, 'World 10', null), w(2, 'World 9', null), w(3, 'Émeraude', null), w(4, 'Eden', null)]).map((x) => x.name)).toEqual(['Eden', 'Émeraude', 'World 9', 'World 10']);
  });

  it('Most maps: maps, then layouts, then A to Z; a failed read last, after a world with none', () => {
    const list = [
      w(1, 'Alpha', { maps: 1, layouts: 0 }),
      w(2, 'Broken', 'failed'),
      w(3, 'Cove', { maps: 3, layouts: 0 }),
      w(4, 'Dune', { maps: 3, layouts: 2 }),
      w(5, 'Empty', { maps: 0, layouts: 0 }),
      w(6, 'Abyss', { maps: 3, layouts: 2 }),
    ];
    expect(mostMapsOrder(list)?.map((x) => x.name)).toEqual(['Abyss', 'Dune', 'Cove', 'Alpha', 'Empty', 'Broken']);
  });

  it('waits while any card is still counted, so the order changes once', () => {
    expect(mostMapsOrder([w(1, 'A', { maps: 1, layouts: 0 }), w(2, 'B', null)])).toBeNull();
    expect(mostMapsOrder([])).toEqual([]);
  });

  it('says how many counts have landed while it waits', () => {
    expect(mostMapsWords(12, 25)).toBe('Most maps · counting 12 of 25');
    expect(mostMapsWords(25, 25)).toBe('Most maps');
    expect(mostMapsWords(0, 0)).toBe('Most maps');
  });
});

describe('a picture’s small copy', () => {
  const S = 'https://media.onlyworlds.com/cdn-cgi/image/width=480,format=auto';
  it('is the media host’s one width of the same path', () => {
    expect(smallPicture('https://media.onlyworlds.com/worlds/sikelia/maps/lipara-base-clear-c417777c.png')).toBe(`${S}/worlds/sikelia/maps/lipara-base-clear-c417777c.png`);
    expect(smallPicture('https://MEDIA.onlyworlds.com/a%20b.webp')).toBe(`${S}/a%20b.webp`);
    expect(smallPicture('https://media.onlyworlds.com/a b.webp')).toBe(`${S}/a%20b.webp`);
    expect(smallPicture('https://media.onlyworlds.com:443/a.webp')).toBe(`${S}/a.webp`);
  });
  it('is never made for another host, a query, a fragment, credentials, a port or a path already under /cdn-cgi/', () => {
    for (const u of [
      null,
      undefined,
      '',
      'not a url',
      'http://media.onlyworlds.com/a.webp',
      'https://media.example/a.webp',
      'https://media.onlyworlds.com.evil.example/a.webp',
      'https://evil.example/https://media.onlyworlds.com/a.webp',
      'https://media.onlyworlds.com/a.webp?width=4000',
      'https://media.onlyworlds.com/a.webp?',
      'https://media.onlyworlds.com/a.webp#x',
      'https://media.onlyworlds.com/a.webp#',
      'https://u:p@media.onlyworlds.com/a.webp',
      'https://u@media.onlyworlds.com/a.webp',
      'https://media.onlyworlds.com:8443/a.webp',
      'https://media.onlyworlds.com/',
      'https://media.onlyworlds.com',
      'https://media.onlyworlds.com/cdn-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com/CDN-CGI/image/width=4000/a.webp',
      'https://media.onlyworlds.com/x/../cdn-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com/x/%2e%2e/cdn-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com/%63dn-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com/%43DN-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com//cdn-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com/%2Fcdn-cgi/image/width=4000/a.webp',
      'https://media.onlyworlds.com/%E0%A4%A.webp',
    ]) expect(smallPicture(u), String(u)).toBeNull();
  });
});

describe('a world on the account’s list', () => {
  it('says what it is to the person, and reads by the list’s role, never /me', () => {
    expect(roleWords({ role: 'owner' })).toBe('yours');
    expect(roleWords({ role: 'collaborator', member_role: 'contributor' })).toBe('a member (contributor)');
    expect(roleWords({ role: 'collaborator', member_role: 'co_builder' })).toBe('a member (co-builder)');
    expect(roleWords({ role: 'collaborator' })).toBe('a member');
    expect(rungOf({ role: 'owner' })).toBe('owner');
    expect(rungOf({ role: 'collaborator' })).toBe('guest');
  });

  it('orders owned first, then joined, each A to Z', () => {
    const w = (n: number, name: string, role: 'owner' | 'collaborator') => ({ id: id(n), name, role });
    expect(accountOrder([w(1, 'beta', 'collaborator'), w(2, 'Zed', 'owner'), w(3, 'alpha', 'collaborator'), w(4, 'Alpha', 'owner')]).map((x) => x.name)).toEqual(['Alpha', 'Zed', 'alpha', 'beta']);
  });
});

describe('the demo worlds built into the page', () => {
  it('are three public worlds, each with its counts and a cover the media host can make small', () => {
    expect(DEMOS.map((d) => d.name.split(':')[0])).toEqual(['Moppetopia', 'Sikelia', 'Blood Meridian']);
    for (const d of DEMOS) {
      expect(isId(d.id)).toBe(true);
      expect(Number.isInteger(d.maps) && Number.isInteger(d.layouts) && d.maps + d.layouts > 0).toBe(true);
      expect(smallPicture(d.cover), d.name).not.toBeNull();
    }
    expect([DEMOS[1].maps, DEMOS[1].layouts]).toEqual([214, 1]);
    // The words after a name are the tool's own text: a curly apostrophe, as the page's other words.
    for (const d of DEMOS) expect(d.words).not.toMatch(/'/);
  });
});
