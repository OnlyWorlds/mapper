// How a Zone looks on a map: the colour and the opacity a person gave it (`atlas_color` and
// `atlas_opacity` on the Zone, the keys other OnlyWorlds tools read and write too), else its kind's tone
// (tones.ts), else today's colour. And what the card offers: the eight swatches, and the kinds.
import { SHAPE_WORDS, toneLook, TONES, type Tone } from './tones';
import type { Shape } from './outline';
import type { Row } from './types';

/** How strongly an area is filled when nobody said: the map still shows through. */
export const FILL_AS_USUAL = 0.25;

/**
 * The ring round a selected region or line: a light band and a dark rim outside it, the same in both themes,
 * so that on any ground, light or dark, one of the two stands at 3:1 or more. Its own colour stays inside.
 */
export const RING = { light: '#ffffff', dark: '#1d1f24' } as const;

/** A colour as a world holds it: `#rgb` or `#rrggbb`, answered as `#rrggbb` in lower case; anything else is none. */
export function zoneColour(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const c = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  return /^#[0-9a-f]{3}$/.test(c) ? `#${[...c.slice(1)].map((d) => d + d).join('')}` : null;
}

/** An opacity as a world holds it: a number, held between 0 and 1; anything else is none. */
export function zoneOpacity(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
}

export interface ZoneInk {
  /** The colour it was given, or null: its tone's, else the theme's. */
  colour: string | null;
  dashed: boolean;
  /** How strongly an area is filled (null: as usual). A line has no fill, so an opacity it holds is not drawn. */
  fill: number | null;
  /** It has a colour of its own or a tone, so its edge is drawn a little wider. */
  told: boolean;
}

/** What a Zone is drawn with. A border keeps its dash whatever its colour. */
export function zoneInk(z: { shape: Shape; tone?: Tone | null; colour?: string | null; opacity?: number | null }): ZoneInk {
  const tone = z.tone ? toneLook(z.tone) : null;
  return {
    colour: z.colour ?? tone?.colour ?? null,
    dashed: tone?.dashed ?? false,
    fill: z.shape === 'polygon' ? z.opacity ?? null : null,
    told: !!(z.colour || tone),
  };
}

/** A colour with an alpha, as a canvas takes it. */
export function withAlpha(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  return `${hex}${Math.round(Math.min(1, Math.max(0, alpha)) * 255).toString(16).padStart(2, '0')}`;
}

/**
 * The eight swatches: one value for both themes, each 3:1 or more against every ground a map is drawn on
 * here (as the tones are), and each told apart from the other seven and from every tone (`zone-look.test.ts`
 * measures both). No green is among them: the forest's own is the only one with room inside those limits.
 */
export const SWATCHES: readonly { name: string; colour: string }[] = [
  { name: 'Red', colour: '#c93a34' },
  { name: 'Orange', colour: '#b85c1c' },
  { name: 'Gold', colour: '#8f6f14' },
  { name: 'Teal', colour: '#1f7f7c' },
  { name: 'Blue', colour: '#3d6fd1' },
  { name: 'Indigo', colour: '#6a4be8' },
  { name: 'Purple', colour: '#8a58c4' },
  { name: 'Pink', colour: '#c03a83' },
];

/** A Zone's kind as its card says it: its supertype, but not one that only names a shape. */
export function kindOf(supertype: unknown): string {
  const s = typeof supertype === 'string' ? supertype.trim() : '';
  return SHAPE_WORDS.has(s.toLowerCase()) ? '' : s;
}

/**
 * The kinds the card offers: those this world's Zones use, the most used first (each once, case aside, as
 * it is written most), then the words that have a tone of their own.
 */
export function kindsOffered(zones: readonly Row[]): string[] {
  const used = new Map<string, Map<string, number>>();
  for (const z of zones) {
    const k = kindOf(z.supertype);
    if (!k) continue;
    const spelt = used.get(k.toLowerCase()) ?? new Map<string, number>();
    spelt.set(k, (spelt.get(k) ?? 0) + 1);
    used.set(k.toLowerCase(), spelt);
  }
  const rows = [...used.values()].map((spelt) => {
    const by = [...spelt].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return { word: by[0][0], n: by.reduce((n, [, m]) => n + m, 0) };
  });
  rows.sort((a, b) => b.n - a.n || a.word.localeCompare(b.word));
  const words = TONES.flatMap((t) => t.words).filter((w) => !used.has(w)).map((w) => w[0].toUpperCase() + w.slice(1));
  return [...rows.map((r) => r.word), ...words];
}
