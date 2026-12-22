// A Pin taken off a map, put back as it was: the body of the create that makes the same Pin again under
// its own id. keel frees a deleted element's id, and a create never writes over a live one (409
// `id_conflict`), so putting back can restore and never replace.
import { FIELD_SCHEMA } from '@onlyworlds/sdk';
import { linkId } from './rows';
import type { Row } from './types';

const FIELDS: ReadonlySet<string> = new Set(Object.keys(FIELD_SCHEMA.pin));
const EXTENSION = /^(x|atlas|shadow)_/;
/** Said by keel of a body it did not serve whole: what it left out could not be put back. */
const NOT_WHOLE = ['known_of', 'x_served_trimmed'];

/**
 * The create's body from the Pin as it was read: its id, its fields, its extension keys, and `hidden`
 * when it was marked. What keel keeps by itself (its seq, its dates, who made it) is left out, since a
 * create may not carry it. Null for a Pin not served whole.
 */
export function putBackBody(pin: Row): Record<string, unknown> | null {
  if (NOT_WHOLE.some((k) => k in pin)) return null;
  const body: Record<string, unknown> = { id: pin.id, name: '' };
  for (const [k, v] of Object.entries(pin)) {
    if (v === undefined || !(FIELDS.has(k) || EXTENSION.test(k))) continue;
    body[k] = k === 'map' ? linkId(v) : v;
  }
  body.name ??= '';
  if (pin.hidden === true) body.hidden = true;
  return body;
}

/** Whether a served row reads as this body was sent: the Pin as put back, not one another hand made. */
export function readsAs(row: Row, body: Readonly<Record<string, unknown>>): boolean {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
  return Object.entries(body).every(([k, v]) => same(k === 'map' ? linkId(row[k]) : row[k], v));
}
