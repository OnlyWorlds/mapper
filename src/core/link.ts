// A line between two elements on the board, its pure part: what may be offered (the SDK's
// `linkFields`, exactly), how each offer reads (`linkPhrase` from the end that holds it, the label where
// it has no phrase), the marks it wears (already linked, a single link that would be replaced, a target
// that is proposed, a holder still saving), the Relation a pair may share when no field fits (read from
// the SDK's `FIELD_SCHEMA` on the build's pin, never a list of ours), and the phrase a drawn line shows.
// Nothing here reads the network or the page.
import { FIELD_SCHEMA, fieldDescription, fieldLabel, linkFields, linkPhrase } from '@onlyworlds/sdk';
import { cp, linkId } from './rows';
import type { LineEdge, Row } from './types';

/** An element at one end of a line: its id, its type (a slug, lowercased), its name. */
export interface End {
  id: string;
  type: string;
  name: string;
}

/** One link field offered: written on `holder`, naming `other`. */
export interface Offer {
  /** `holder:field`: what a choice names. */
  key: string;
  holder: End;
  other: End;
  field: string;
  kind: 'single_link' | 'multi_link';
  /** How it reads from the holder's end: the phrase, else the field's label. */
  text: string;
  /** What the field means, in the standard's words (its hover and accessible description). */
  description: string | null;
  /** The holder's field already names the other: choosing it does nothing. */
  linked: boolean;
  /** A single link that names another element now: choosing replaces it (these words say so). */
  replaces: string | null;
  /** The other end is proposed by an AI seat and not yet accepted. */
  proposed: boolean;
  /** The holder has a write queued or in flight: the offer is off, with these words. */
  busy: string | null;
}

export interface OfferGroup {
  /** "On Ada": the element that holds the fields below. */
  head: string;
  holder: string;
  offers: Offer[];
}

/** The Relation a pair can share when no link field joins them: each id into its type's list. */
export interface RelationPlan {
  /** The Relation's lists and what goes in each (for one type twice, both ids in one list). */
  lists: Record<string, string[]>;
}

export interface OfferSheet {
  groups: OfferGroup[];
  /** More than this many offers carry a filter. */
  filter: boolean;
  /** One type twice: Swap writes the fields on the other end instead. */
  swap: boolean;
  /** No field joins them: what to say, and the Relation offered where one can hold both. */
  none: { words: string; relation: RelationPlan | null } | null;
}

/** Past this many offers the sheet carries a filter. */
export const FILTER_PAST = 6;

/** A list as served: ids, or expanded objects with ids. */
export function idsOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const id = linkId(x);
    if (id) out.push(id);
  }
  return out;
}

/** Whether a field of a row already names this element (a single link that is it, a list that holds it). */
export function holdsLink(row: Row | undefined | null, field: string, kind: 'single_link' | 'multi_link', other: string): boolean {
  if (!row) return false;
  return kind === 'multi_link' ? idsOf(row[field]).includes(other) : linkId(row[field]) === other;
}

/** Proposed by an AI seat and not yet accepted: keel marks such an element with an object under `x_review_proposed`. */
export function isProposedRow(row: Row | undefined | null): boolean {
  const m = row?.x_review_proposed;
  return !!m && typeof m === 'object';
}

/** "Ada's", "the Harbour's": a name made possessive. */
export function possessive(name: string): string {
  return `${name}’s`;
}

/**
 * How an offer reads from the end that holds it: the phrase where phrases.json has one, else the
 * field's label lowercased, so the phrases and the labels never mix cases in one list.
 */
export function offerText(on: string | null, field: string): string {
  const p = on ? linkPhrase(on, field) : undefined;
  return p && p.from === 'phrases' ? p.out : fieldLabel(field).toLowerCase();
}

/**
 * One link as the Selected card says it, in the words Link to offers, read from the end that holds the
 * field: "Drip Plaza: part of Puddleton", "Ada: rival of Ben".
 */
export function linkWords(holder: string, holderType: string | null, field: string, other: string): string {
  return `${holder}: ${offerText(holderType, field)} ${other}`;
}

export interface SheetInput {
  /** The element the act started from (Link to… on its Pin). */
  start: End;
  other: End;
  /** One type twice: the fields are written on the other end. */
  swapped?: boolean;
  /** The store's row of an element now (the marks are read from it, at the choice too). */
  rowOf: (id: string) => Row | undefined;
  /** An element's name as the store has it, or null. */
  nameOf: (id: string) => string | null;
  /** Whether a write to this element is queued or in flight. */
  busy: (id: string) => boolean;
}

/** One offer with its marks read from the store's row now. */
function offerOf(holder: End, other: End, field: string, kind: Offer['kind'], i: SheetInput): Offer {
  const row = i.rowOf(holder.id);
  const linked = holdsLink(row, field, kind, other.id);
  let replaces: string | null = null;
  if (kind === 'single_link' && !linked) {
    const now = linkId(row?.[field]);
    if (now) {
      const label = fieldLabel(field).toLowerCase();
      const name = i.nameOf(now);
      replaces = name
        ? `${possessive(holder.name)} ${label} is ${name} now: choosing this replaces it.`
        : `${possessive(holder.name)} ${label} names another element now: choosing this replaces it.`;
    }
  }
  return {
    key: `${holder.id}:${field}`,
    holder,
    other,
    field,
    kind,
    text: offerText(holder.type, field),
    description: fieldDescription(holder.type, field) ?? null,
    linked,
    replaces,
    proposed: isProposedRow(i.rowOf(other.id)),
    busy: i.busy(holder.id) ? busyWords(holder.name) : null,
  };
}

/**
 * Two fields of one holder can read alike (a Creature's `abilities` and `actions`, "can use" both): each of
 * those says its field's label after its words. A card and a drawn line keep the words alone.
 */
function toldApart(offers: Offer[]): Offer[] {
  const alike = (o: Offer) => offers.some((x) => x !== o && x.text === o.text);
  return offers.map((o) => (alike(o) ? { ...o, text: `${o.text} (${fieldLabel(o.field).toLowerCase()})` } : o));
}

/** An offer whose holder has a write queued or in flight is off, with these words. */
export function busyWords(name: string): string {
  return `A change to ${name} is still saving. Link it when it is saved.`;
}

export const PROPOSED_WORDS = 'Proposed by an AI seat, not yet accepted: the link goes if it is declined.';

/**
 * The offer for a line from `start` to `other`: `linkFields(start.type, other.type)` exactly. One type
 * twice: each field once, written on the element the act started from (on the other with `swapped`).
 * Two types: grouped by the element that holds the field, the start's group first, each in the table's
 * order. No field: the words, and the Relation where its schema has a list for each type.
 */
export function offerSheet(i: SheetInput): OfferSheet {
  const { start, other } = i;
  const fields = linkFields(start.type, other.type);
  if (!fields.length) return { groups: [], filter: false, swap: false, none: noneFor(start, other) };
  const groups: OfferGroup[] = [];
  if (start.type === other.type) {
    const [holder, named] = i.swapped ? [other, start] : [start, other];
    groups.push({ head: `On ${holder.name}`, holder: holder.id, offers: toldApart(fields.map((f) => offerOf(holder, named, f.field, f.kind, i))) });
    return { groups, filter: fields.length > FILTER_PAST, swap: true, none: null };
  }
  for (const [holder, named] of [[start, other], [other, start]] as const) {
    const mine = fields.filter((f) => f.on === holder.type);
    if (mine.length) groups.push({ head: `On ${holder.name}`, holder: holder.id, offers: toldApart(mine.map((f) => offerOf(holder, named, f.field, f.kind, i))) });
  }
  return { groups, filter: fields.length > FILTER_PAST, swap: false, none: null };
}

/**
 * The other elements a line from `start` may reach, among those with a Pin on this Map: every Pin of
 * the start's own element left out (a second one included), each element once, only those whose body
 * is held (`endOf` answers null otherwise), by name.
 */
export function linkTargets(start: string, onMap: Iterable<string>, endOf: (el: string) => End | null): End[] {
  const out: End[] = [];
  const seen = new Set<string>();
  for (const el of onMap) {
    if (el === start || seen.has(el)) continue;
    seen.add(el);
    const e = endOf(el);
    if (e) out.push(e);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) || cp(a.id, b.id));
}

/** A type as a sentence starts it: "A Law", "An Ability". */
export function aType(type: string): string {
  const word = type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
  return `${/^[AEIOU]/.test(word) ? 'An' : 'A'} ${word}`;
}

/** Two of a type, in the plural as a person says it: "Two families". */
export function twoOf(type: string): string {
  const one = type.toLowerCase();
  const many = one === 'species' ? 'species' : one === 'phenomenon' ? 'phenomena' : one.endsWith('y') ? `${one.slice(0, -1)}ies` : `${one}s`;
  return `Two ${many}`;
}

/** What the offer says when no field joins the two, and the Relation it offers where one can hold both. */
export function noneFor(a: End, b: End): { words: string; relation: RelationPlan | null } {
  const pair = a.type === b.type ? twoOf(a.type) : `${aType(a.type)} and ${aType(b.type).replace(/^A/, 'a')}`;
  const relation = relationPlan(a, b);
  return { words: relation ? `${pair} share no link.` : `${pair} cannot be linked here.`, relation };
}

/** The Relation's list for a type: its first multi link that names that type, read from the schema. */
export function relationListFor(type: string): string | null {
  const fields = (FIELD_SCHEMA as Record<string, Record<string, { type: string; target?: string }>>).relation ?? {};
  for (const [name, f] of Object.entries(fields)) if (f.type === 'multi_link' && f.target === type) return name;
  return null;
}

/** Each element into its type's list (a Character into `characters`, never `actor`); one type twice, both into that list. */
export function relationPlan(a: End, b: End): RelationPlan | null {
  const fa = relationListFor(a.type);
  const fb = relationListFor(b.type);
  if (!fa || !fb) return null;
  if (fa === fb) return { lists: { [fa]: [a.id, b.id] } };
  return { lists: { [fa]: [a.id], [fb]: [b.id] } };
}

/** The Relation's name as first offered: "Ada and the Harbour". */
export function relationName(a: End, b: End): string {
  return `${a.name} and ${b.name}`;
}

/**
 * The phrase a drawn line shows: its first link in `linkFields(a, b)` order, `a` the end whose id sorts
 * first, read at that phrase's side (the holder's end for `out`, the named end for `back`), with
 * "and N more" when the line holds more. A link no table row names reads its label from its holder.
 */
export function linePhrase(a: End, b: End, edges: readonly LineEdge[]): { text: string; at: 'a' | 'b' } | null {
  if (!edges.length) return null;
  const [x, y] = cp(a.id, b.id) <= 0 ? [a, b] : [b, a];
  const order = linkFields(x.type, y.type);
  const rank = (e: LineEdge) => {
    const t = e.source === x.id ? x.type : y.type;
    const i = order.findIndex((f) => f.on === t && f.field === e.field);
    return i < 0 ? order.length : i;
  };
  const first = [...edges].sort((p, q) => rank(p) - rank(q))[0];
  const holderType = first.source === a.id ? a.type : b.type;
  const p = linkPhrase(holderType, first.field);
  const out = !p || p.side === 'out';
  const text = p ? (out ? p.out : p.back) : fieldLabel(first.field);
  const standsAt = out ? first.source : first.target;
  const more = edges.length - 1;
  return { text: more ? `${text} and ${more} more` : text, at: standsAt === a.id ? 'a' : 'b' };
}
