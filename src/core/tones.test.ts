import { describe, expect, it } from 'vitest';
import { kindWords, toneLook, toneOf, toneOfWords, TONES } from './tones';

const lum = (hex: string) => {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe('a Zone’s tone from its supertype, then its subtype', () => {
  it('each word of the table names its tone, case aside', () => {
    const want: Record<string, string> = {
      river: 'water', stream: 'water', lake: 'water', sea: 'water', coast: 'water', water: 'water',
      road: 'road', path: 'road', trail: 'road', route: 'road',
      forest: 'forest', wood: 'forest',
      border: 'border', boundary: 'border',
    };
    for (const [w, t] of Object.entries(want)) {
      expect(toneOfWords(w)).toBe(t);
      expect(toneOfWords(w.toUpperCase())).toBe(t);
    }
    expect(TONES.flatMap((t) => t.words).length).toBe(Object.keys(want).length);
  });

  it('a whole word of a longer value, or the word with an s', () => {
    expect(toneOfWords('Mountain stream')).toBe('water');
    expect(toneOfWords('Sea lane')).toBe('water');
    expect(toneOfWords('Old Roads')).toBe('road');
    expect(toneOfWords('the Woods')).toBe('forest');
    expect(toneOfWords('Riverside')).toBeNull();
    expect(toneOfWords('Woodland')).toBeNull();
  });

  it('any other word, an empty value or no value keeps today’s colour (null)', () => {
    for (const v of ['Chora', 'Lagoon', 'line', 'polygon', 'Territory', '', '   ', null, undefined, 7]) expect(toneOfWords(v)).toBeNull();
    expect(toneOf('Territory', 'Settled')).toBeNull();
  });

  it('the supertype first; the subtype only when the supertype names none', () => {
    expect(toneOf('line', 'River')).toBe('water');
    expect(toneOf('Route', 'River')).toBe('road');
    expect(toneOf('Boundary', 'Patrol')).toBe('border');
    expect(toneOf(null, 'Path')).toBe('road');
  });

  it('two tones in one value: the table’s order (water first)', () => {
    expect(toneOfWords('River road')).toBe('water');
  });

  it('a border is dashed, the others are not', () => {
    expect(toneLook('border').dashed).toBe(true);
    for (const t of ['water', 'road', 'forest'] as const) expect(toneLook(t).dashed).toBe(false);
  });

  it('every colour stands at 3:1 or more on the plan grounds, light and dark, and on Sikelia’s picture (median)', () => {
    const grounds = ['#f7f6f2', '#e6e3db', '#1a1c20', '#0f1012'].map(lum).concat([0.673]);
    for (const t of TONES) for (const g of grounds) expect(ratio(lum(t.look.colour), g)).toBeGreaterThanOrEqual(3);
  });
});

describe('a Zone or Marker’s card names what it is', () => {
  it('its supertype and subtype, either, or nothing', () => {
    expect(kindWords('Territory', 'Settled')).toBe('Territory · Settled');
    expect(kindWords('Territory', '')).toBe('Territory');
    expect(kindWords('', 'Patrol')).toBe('Patrol');
    expect(kindWords(' ', null)).toBeNull();
  });
  it('a supertype that only names a shape (line, polygon, point, area, case aside) is left out: the subtype alone, or nothing', () => {
    expect(kindWords('line', 'River')).toBe('River');
    expect(kindWords('Polygon', 'Chora')).toBe('Chora');
    expect(kindWords(' point ', 'Well')).toBe('Well');
    expect(kindWords('AREA', 'Marsh')).toBe('Marsh');
    expect(kindWords('line', '')).toBeNull();
    expect(kindWords('Lines', 'River')).toBe('Lines · River');
  });
});

describe('a Zone outline’s words: the Zone’s, else its Markers’', () => {
  it('reads the Zone first, then the first Marker by id that says something', async () => {
    const { zoneWords } = await import('./scene');
    expect(zoneWords({ id: 'z', supertype: 'line', subtype: 'River' }, [{ id: 'm', supertype: 'Road' }])).toEqual({ tone: 'water', said: 'River' });
    expect(zoneWords({ id: 'z' }, [{ id: 'm2', subtype: 'Forest' }, { id: 'm1', supertype: 'Boundary' }, { id: 'm0' }])).toEqual({ tone: 'border', said: 'Boundary' });
    expect(zoneWords(undefined, [])).toEqual({ tone: null, said: null });
  });
});
