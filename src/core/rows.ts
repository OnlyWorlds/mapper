// Small readers of a served body's plain keys. They read what a row says, never what a reader of
// the SDK derives (map space, layouts and links are the SDK's).
import { ELEMENT_TYPES, FIELD_SCHEMA, SERVER_FIELDS } from '@onlyworlds/sdk';
import type { Row } from './types';

const TYPES: ReadonlySet<string> = new Set(ELEMENT_TYPES);

/**
 * A served element type (a Pin's `element_type`), lower-cased, only when it is one of the 22 element
 * types: it becomes a request path, on the account token too, so a stranger's word never does.
 */
export function elementTypeOf(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.toLowerCase();
  return TYPES.has(t) ? t : null;
}

/** A link as served: an id string, or an expanded object with an id. */
export function linkId(v: unknown): string | null {
  if (typeof v === 'string' && v) return v;
  if (v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string') return (v as { id: string }).id;
  return null;
}

export function str(row: Row | undefined | null, key: string): string | null {
  const v = row?.[key];
  return typeof v === 'string' && v.trim() ? v : null;
}

export function whole(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isId(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v);
}

/** A picture is drawn only from an `https:` address. */
export function httpsUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Code point order, the order the SDK's readers sort ids in. */
export function cp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Names in a reading order: case and accents folded, then code point order as the tie. */
export function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' }) || cp(a, b);
}

/**
 * What a served body holds that a create may not carry, or would leave out: the server's own columns, its
 * marks on a body it did not serve whole, and what it works out for a reader. `hidden` is one a create reads
 * by itself, so the caller says it.
 */
const SERVED_ONLY: ReadonlySet<string> = new Set([...SERVER_FIELDS, 'world', 'hidden', 'known_of', 'x_served_trimmed', 'left_out_seal', 'date_labels']);

/** Whether a served key goes with an element that is made again as it was: every one but those, one this page does not know too. */
export function goesBack(key: string): boolean {
  return !SERVED_ONLY.has(key);
}

const EXTENSION = /^(x|atlas|shadow)_/;
/** Whether this page knows a key of this type: a field of the standard as its SDK has it, or an extension's. */
export function known(type: string, key: string): boolean {
  return key === 'id' || key === 'type' || key === 'hidden' || EXTENSION.test(key) || key in ((FIELD_SCHEMA as Record<string, object>)[type] ?? {});
}

/**
 * The body again without a key the server would not take, when it is one this page does not know: one the
 * server keeps to itself and this page has never heard of. Null when the refusal is about anything else.
 */
export function withoutUnknown(type: string, body: Readonly<Record<string, unknown>>, param: unknown): Record<string, unknown> | null {
  if (typeof param !== 'string' || !(param in body) || known(type, param)) return null;
  const { [param]: _, ...rest } = body;
  return rest;
}
