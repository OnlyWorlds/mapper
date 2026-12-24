// What the page says about dates: on the line of time, on a card whose thing is not there now, at the two
// date fields of a region. `say` is the calendar's way of naming a date, or the plain number.
import { DATE_RANGE, inRange, isMoment, type Span } from './dates';

export const ALL_DATES = 'All dates';
export const PLAY = 'Play';
export const PAUSE = 'Pause';
export const FROM = 'From';
export const UNTIL = 'Until';
/** Under Until: its date is the first one the region is not there. */
export const MEET_LINE = '“Until 320” and the next one “From 320” meet, with nothing between.';

export type Say = (date: number) => string;

/** When a thing is there, for one that is not there now. `name`: whose dates they are, where it is not the card's own. */
export function thereWords(s: Span, say: Say, name: string | null = null): string {
  const it = `${name ?? 'It'} is there`;
  if (isMoment(s)) return `${it} at ${say(s.start!)} only.`;
  if (s.start === null) return s.end === null ? `${it} at every date.` : `${it} until ${say(s.end)}.`;
  return `${it} from ${say(s.start)}${s.end === null ? '' : ` until ${say(s.end)}`}.`;
}

export function notThereWords(date: number, say: Say, when: readonly string[]): string {
  return [`Not on the map at ${say(date)}.`, ...when].join(' ');
}

// ---- the two fields

export type DateField = 'start' | 'end';
export type DateFault = 'number' | 'range' | 'order';

const REACH = `from ${DATE_RANGE.first} to ${DATE_RANGE.last}`;

/** Why a date was not saved, at its field: what did not happen, then the one thing to do. */
export function dateFaultWords(at: DateField, why: DateFault): string {
  if (why === 'number') return 'Not saved: a date is a whole number. Write one, or leave the field empty.';
  if (why === 'range') return `Not saved: dates go ${REACH}. Write one of those, or leave the field empty.`;
  return at === 'end' ? 'Not saved: Until is before From. Write a later one, or leave it empty.' : 'Not saved: From is after Until. Write an earlier one, or leave it empty.';
}

/** The same, once the card it stood on is closed. */
export function datesLeftWords(name: string, why: DateFault): string {
  const said = { number: 'a date is a whole number', range: `dates go ${REACH}`, order: 'Until was before From' }[why];
  return `The dates of ${name} were not saved: ${said}. Open its card to write them again.`;
}

/** A map kept in this browser from before the fields held to the server's dates: said at Save, before anything is sent. */
export function dateTooFarWords(what: string, name: string | null, at: DateField, date: number): string {
  return `The map is not saved: ${at === 'start' ? FROM : UNTIL} of ${what}${name ? ` “${name}”` : ' with no name'} is ${date}, and dates go ${REACH}. Write one of those on its card, then press Save.`;
}

/** What was typed in a date field: a whole number, below zero too, or nothing (null); `undefined` for anything else. How far dates go is `leftDates`' to say. */
export function typedDate(text: string): number | null | undefined {
  const t = text.trim().replace(/^\u2212/, '-');
  if (!t) return null;
  if (!/^[+-]?\d+$/.test(t)) return undefined;
  return Number(t) + 0;
}

export interface TypedDates {
  /** What is typed in each field and not saved yet. */
  start?: string;
  end?: string;
}

/**
 * What leaving a field does: the dates to save (both, where the other waited for this one), or why not. A field
 * the other of which holds no date is held against what the world has there.
 */
export function leftDates(at: DateField, typed: TypedDates, world: Span): { save: Partial<Span> } | { fault: DateFault } {
  const own = typedDate(typed[at] ?? '');
  if (own === undefined) return { fault: 'number' };
  if (own !== null && !inRange(own)) return { fault: 'range' };
  const other: DateField = at === 'start' ? 'end' : 'start';
  const there = typed[other] === undefined ? undefined : typedDate(typed[other]);
  const said = typeof there === 'number' && !inRange(there) ? undefined : there;
  const next = { ...world, [at]: own, ...(said === undefined ? {} : { [other]: said }) } as Span;
  if (next.start !== null && next.end !== null && next.end < next.start) return { fault: 'order' };
  return { save: said === undefined ? { [at]: own } : { [at]: own, [other]: said } };
}
