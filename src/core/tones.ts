// A Zone's tone on a map: what its supertype (then its subtype) says it is, drawn in that colour.
// The table is the one place these words and colours live; a word not in it keeps today's colour
// (a line in the road brown of the theme, an area in the zone grey-blue). More words go in when a
// world asks for them.
//
// Matching: case aside, a word of the table (or the word with an s) is found as a whole word of the
// supertype ("River", "Mountain stream", "sea lane", "Woods"); the supertype is read first, and only when it names no tone is the
// subtype read. Where one value holds two tones' words, the table's order decides (water first).
//
// The colours are one value for both themes, chosen so each stands at 3:1 or more against every
// ground a map is drawn on here (WCAG 1.4.11, non-text contrast): the plan's frame and the space
// around it, light and dark (#f7f6f2, #e6e3db, #1a1c20, #0f1012), and the median of Sikelia's
// picture (relative luminance 0.673). The measures are in `tones.test.ts`.

export type Tone = 'water' | 'road' | 'forest' | 'border';

export interface ToneLook {
  /** The stroke, and the area's tint. */
  colour: string;
  /** A dashed stroke (a border). */
  dashed: boolean;
}

/** The table: each tone's words and its look, in the order a tie is read. */
export const TONES: readonly { tone: Tone; words: readonly string[]; look: ToneLook }[] = [
  { tone: 'water', words: ['river', 'stream', 'lake', 'sea', 'coast', 'water'], look: { colour: '#2f6fb5', dashed: false } },
  { tone: 'road', words: ['road', 'path', 'trail', 'route'], look: { colour: '#8f6236', dashed: false } },
  { tone: 'forest', words: ['forest', 'wood'], look: { colour: '#3f7f3a', dashed: false } },
  { tone: 'border', words: ['border', 'boundary'], look: { colour: '#6b7078', dashed: true } },
];

const LOOK = new Map(TONES.map((t) => [t.tone, t.look]));

export function toneLook(tone: Tone): ToneLook {
  return LOOK.get(tone)!;
}

/** The tone one value names, or null. */
export function toneOfWords(v: unknown): Tone | null {
  if (typeof v !== 'string') return null;
  const words = new Set(v.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  if (!words.size) return null;
  for (const t of TONES) if (t.words.some((w) => words.has(w) || words.has(`${w}s`))) return t.tone;
  return null;
}

/** A Zone's tone: its supertype's, else its subtype's, else null (today's colour). */
export function toneOf(supertype: unknown, subtype: unknown): Tone | null {
  return toneOfWords(supertype) ?? toneOfWords(subtype);
}

/** Supertypes that only name a shape, which the card already says ("A line of 9 points"). */
export const SHAPE_WORDS: ReadonlySet<string> = new Set(['line', 'polygon', 'point', 'area']);

/**
 * What a Zone or Marker is, in its card's words: "Territory · Settled", "River", or null when it
 * says nothing. A supertype that is only a shape word is left out ("line" with "River" reads "River").
 */
export function kindWords(supertype: unknown, subtype: unknown): string | null {
  const raw = typeof supertype === 'string' ? supertype.trim() : '';
  const s = SHAPE_WORDS.has(raw.toLowerCase()) ? '' : raw;
  const b = typeof subtype === 'string' ? subtype.trim() : '';
  if (s && b) return `${s} · ${b}`;
  return s || b || null;
}
