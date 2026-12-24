// When a thing on a map is there: a region's or a line's own dates, a Pin's element's. Atlas's date rule
// (its map's date bar), taken over as it stands with its cases, so that one world reads the same in both tools:
//   - there from its start up to, not including, its end: two that meet at a date are never both there;
//   - no start: from the beginning. No end: from its start on. No date: always;
//   - one whose end is not after its start is a moment: there at its start, and at no other date.
// Pure: it knows no page and no calendar. A date is a whole number on the world's own line of time.

export interface Span {
  start: number | null;
  end: number | null;
}

const NEVER_SAID: Span = { start: null, end: null };

/**
 * The fields that say when an element is there, by its type. A Narrative is left out: its dates say when it
 * is told, not when it happens. The standard has no date of death, so a Character stays from their birth on.
 */
const DATE_FIELDS: Readonly<Record<string, { start: string; end?: string }>> = {
  character: { start: 'birth_date' },
  creature: { start: 'birth_date' },
  collective: { start: 'formation_date' },
  construct: { start: 'start_date', end: 'end_date' },
  event: { start: 'start_date', end: 'end_date' },
  institution: { start: 'founding_date' },
  location: { start: 'founding_date' },
  relation: { start: 'start_date', end: 'end_date' },
  title: { start: 'grant_date', end: 'revoke_date' },
  law: { start: 'date' },
  zone: { start: 'start_date', end: 'end_date' },
};

/** The dates the server holds, the first and the last; any other is refused. */
export const DATE_RANGE = { first: -2147483648, last: 2147483647 } as const;

export const inRange = (date: number): boolean => date >= DATE_RANGE.first && date <= DATE_RANGE.last;

/** A date as a world holds it: a number, or text that is one; anything else is none, blanks alone too. */
export function dateOf(raw: unknown): number | null {
  if (typeof raw !== 'number' && (typeof raw !== 'string' || !raw.trim())) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** When an element is there, by its type's own date fields; `type` where its row does not say it. */
export function elementSpan(el: object | null | undefined, type: unknown = (el as { type?: unknown } | null | undefined)?.type): Span {
  // Own keys only: a type of somebody's named like `toString` has no dates.
  const fields = typeof type === 'string' && Object.prototype.hasOwnProperty.call(DATE_FIELDS, type) ? DATE_FIELDS[type] : undefined;
  if (!el || !fields) return NEVER_SAID;
  const row = el as Record<string, unknown>;
  return { start: dateOf(row[fields.start]), end: fields.end ? dateOf(row[fields.end]) : null };
}

export function isDated(s: Span): boolean {
  return s.start !== null || s.end !== null;
}

/** It is there at one date only: its end is not after its start. */
export function isMoment(s: Span): boolean {
  return s.start !== null && s.end !== null && s.end <= s.start;
}

/** Whether it is there at `date`; null is all dates, where everything is. */
export function spanShownAt(s: Span, date: number | null): boolean {
  if (date === null) return true;
  const { start, end } = s;
  if (start !== null && date < start) return false;
  if (end === null || date < end) return true;
  return isMoment(s) && date === start;
}

/** The first and the last date among them, in whole numbers, widened to `also`; null when none has one. */
export function spanDateRange(spans: readonly Span[], also: number | null): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of spans) for (const d of [s.start, isMoment(s) ? null : s.end]) {
    if (d === null) continue;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  if (min === Infinity) return null;
  if (also !== null) {
    min = Math.min(min, also);
    max = Math.max(max, also);
  }
  return { min: Math.floor(min), max: Math.ceil(max) };
}

/** Each date where something begins or ends, once, in order. The end of a moment is none: nothing ends there. */
export function marksOf(spans: readonly Span[]): number[] {
  const out = new Set<number>();
  for (const s of spans) {
    if (s.start !== null) out.add(s.start);
    if (s.end !== null && !isMoment(s)) out.add(s.end);
  }
  return [...out].sort((a, b) => a - b);
}

/**
 * Where a date stands among the marks: the same for two dates between which nothing begins or ends, so the
 * map is drawn anew only when it changes.
 */
export function placeAmong(marks: readonly number[], date: number | null): string {
  if (date === null) return 'all';
  let lo = 0;
  let hi = marks.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (marks[mid] < date) lo = mid + 1;
    else hi = mid;
  }
  return marks[lo] === date ? `at ${lo}` : `before ${lo}`;
}
