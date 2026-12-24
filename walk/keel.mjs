// A played keel for a world's writes, in memory: the rules a board's writes meet on the real server,
// as keel's origin/main has them. The walks route www.onlyworlds.com through it (walk/board.mjs,
// walk/live-board.mjs with LIVE_PLAYED=1) and the unit tests call it through a fetch of their own.
//   - every row served carries `change_seq`, a whole number that rises on every write to the world;
//   - If-Match is a quoted seq; a stale one is 412 `precondition_failed` with `current` beside it;
//   - DELETE of a Pin not live (never there, or deleted) is the no-op 204; PATCH of one is 404; GET of
//     a deleted one is 410, with its `change_seq` beside the envelope;
//   - a create keeps a client id; a live holder of that id, of any type or world, is 409 `id_conflict`, and
//     a deleted element's id is free again (its next delete answers by the newer seq) to the owner, a
//     co-builder and whoever deleted it; to anyone else it is 409 `id_deleted`;
//   - a create's `hidden: true` makes it hidden, for the owner and a co-builder (403 `hidden_not_allowed`
//     for anyone else); `world`, `created_by` and what keel says of the last write are dropped from it; its
//     seq, its dates, `known_of`, `x_served_trimmed` and a field the type does not have are 422; an Idempotency-Key
//     seen with the same bytes replays the first answer (`Idempotent-Replay: true`), with other bytes
//     is 409 `idempotency_error`, while its first request runs is 409 `idempotency_in_flight`;
//   - a write key's writes need the PIN: the owner's, the world's PIN where it has one; a person's,
//     their own account PIN, always. Missing: 401 "A PIN is required" (not counted). Wrong: 401
//     "Incorrect PIN." counted on the account; ten wrong ones and the account's PIN checks are held
//     (429 `rate_limited`, `param: API-Pin`, Retry-After). GET /me checks a PIN sent with it;
//   - an AI seat's create is 201 marked `x_review_proposed`; its patch in a world that takes its
//     writes as proposals is 202 `{proposal}`; a contributor's write on another's Pin is 403;
//   - `invalid_link` (400, `param` the field) when a Pin names a Map or an element not in the world;
//   - a create of any type keeps its client id; its link fields, a patch's and a link edit's are checked
//     against the world (FIELD_SCHEMA's targets): a link to an element not there is `invalid_link` with
//     `target_type` and `target_id` inside the envelope, checked after If-Match, as keel orders them;
//   - `POST /{type}/{id}/links/{field}` `{add, remove}`: an atomic merge on a list (adds dedupe, removes
//     tolerate absent ids), If-Match as on a patch; a field that is no list of the type is 422; a holder
//     not live is 404;
//   - an element holding more link ids than the world's bar (`linkBar`, keel's 5,000) after a write is
//     422 `invalid_request` with `limit: element_link_ids`, nothing saved;
//   - every write stamps `changed_by` (the key's membership, null for the owner's keys) and `changed_client` (the
//     name in X-OW-Client, null when none was sent); a delete's clean-up of links leaves both as they were, and
//     a public world's reader without a key is served neither, nor `created_by`;
//   - a whole-number field (a date among them) past 32 bits, below or above, is 422;
//   - a PATCH with one half of a Pin's `element_type` and `element_id`, or one of the two empty, is 422;
//   - a seeded row may carry `x_review_proposed` (an element an AI seat proposed), served as it is.
// For a sign-in (an account token, `Authorization: Bearer ow_a_...`):
//   - GET /account/worlds lists the worlds the account owns or is a member of, each row with `role`
//     (owner or collaborator) and, for a member, `member_role`; a world is read on the token with
//     `?world=` by its owner or a member;
//   - POST /account/worlds makes a world the account owns, `{name, pin?, key_name?}`: 201 with its row and its one write
//     key, shown once; an account with no PIN must send one of 4 digits, which becomes its PIN (left out: 422
//     naming `pin`); with one, a PIN sent is checked first (wrong: 401 naming `pin`, nothing made). Sent twice it makes two,
//     but under one Idempotency-Key one: the second answer is the same world without its key, and other bytes
//     are 409 `idempotency_error`;
//   - POST /account/worlds/{id}/keys mints a world key (owner: the owner's key; member: a person's key
//     at their role), never replayed: a second mint under the same Idempotency-Key makes a second key;
//     a member's write key while their account has no PIN is 409 `pin_required`; `keep` and `bound`
//     are true or false, and both true is 422 `invalid_request` naming `bound`; the row says `kept`,
//     `bound` and `ended`;
//   - GET /account/worlds/{id}/keys/made?key= names the key a mint under that key made (revoked or
//     not), one 404 for anything else; DELETE /account/worlds/{id}/keys/{keyId} revokes it (204, a
//     revoked one too), and a revoked key then answers 401 `key_revoked`;
//   - DELETE /account/tokens/{id} revokes one of the account's tokens: its unkept keys go with it, unless the account
//     holds another live token of the same client and this one was live, when that one takes them; a
//     bound key never passes, it goes with its own token; a revoked or ended token is 401.
// For a picture and the rows of a whole map:
//   - POST /media/ticket (a write key and its PIN, no body): 201 with a ticket for one upload under
//     `u/<world>/`, 10 minutes long; an account over its image storage is 403 `storage_full`, a world over
//     its day's tickets 429 `quota_exceeded` (`imageRoom` and `ticketsPerDay` set them);
//   - POST /v1/upload on the media host: the ticket alone, the type read from the bytes, `X-Key` as the
//     object's name (its prefix and its extension checked); a name held is 409 `exists` with its `url`,
//     asked before the ticket is spent; a spent ticket is 401 `ticket_used`; nothing is ever overwritten;
//     its errors are `{ error: code }`, not the API's envelope;
//   - POST /media/remove-ticket, then POST /v1/remove on the media host: 404 for a picture not there, 409
//     `upload_pending` while an upload of the caller's is not yet reported (`holdReports`), 409
//     `removal_in_flight` for ten minutes after a removal ticket;
//   - POST /bulk: 200 whatever its rows say, a slot each, none with a `change_seq`. `create_only`: a held id
//     is that slot's 409 `id_conflict`. `atomic`: any refusal and nothing is written, while the rows that
//     would have gone still say 201. Links are checked against the batch and the world together, and a row
//     that links to a refused one is refused too. Unknown keys, over 1,000 rows, a wrong `create_only`:
//     422 for the whole; over 2.5 MB: 413. An answer is kept under its Idempotency-Key, refusals included.
//   - GET /{type}/{id}/backlinks: the head of every element that links to it (`source_type` for one type).
// Faults are queued by the walk: `keel.fault({ on, then })`, used once each (see `handle`).

import { FIELD_SCHEMA } from '@onlyworlds/sdk';

const MEDIA_ORIGIN = 'https://media.onlyworlds.com';
const UPLOAD_ORIGIN = 'https://upload.onlyworlds.com';
const MEDIA_MAX = 15 * 1024 * 1024;
const TICKET_MS = 600_000;
const BULK_MAX = 1000;
const BODY_MAX = 2_621_440;
const IDS_MAX = 200;
const OBJECT_KEY = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/;

/** A picture's kind from its first bytes, as the media host reads it. */
function sniff(b) {
  const ascii = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) return 'avif';
  return null;
}

const TYPES = ['ability', 'character', 'collective', 'construct', 'creature', 'event', 'family', 'institution', 'language', 'law', 'location', 'map', 'marker', 'narrative', 'object', 'phenomenon', 'pin', 'relation', 'species', 'title', 'trait', 'zone'];

/** Keys a create may carry and keel leaves out, and those it refuses by name. */
const DROPPED = new Set(['world', 'created_by', 'changed_by', 'changed_via', 'changed_client', 'doors']);
const REFUSED = new Set(['created_at', 'updated_at', 'change_seq', 'known_of', 'x_served_trimmed']);

const envelope = (code, message, extra = {}) => ({ error: { code, message, type: code, ...extra } });

/**
 * worlds: [{ id, name, says (keys the World itself carries, such as `x_calendar`), pin, proposals, owner, members: { account: { role, membership } }, rows: { type: [row] } }]
 * keys:   { key: { world, scope, kind, role, account, membership } }
 * accounts: { account: { pin } }  (a person's own PIN; an owner's account holds the wall's count)
 * extraFields: { type: [field] }  (fields the standard gained after the SDK the page is built on)
 */
export function playedKeel({ worlds = [], keys = {}, accounts = {}, cors = { 'access-control-allow-origin': '*' }, extraFields = {} } = {}) {
  const W = new Map();
  for (const w of worlds) {
    const rows = new Map();
    let seq = w.seqStart ?? 100;
    for (const t of TYPES) rows.set(t, new Map());
    for (const [t, list] of Object.entries(w.rows ?? {})) for (const r of list) rows.get(t).set(r.id, { changed_by: null, changed_client: null, ...r, type: t, change_seq: r.change_seq ?? ++seq });
    W.set(w.id, { id: w.id, says: w.says ?? {}, name: w.name ?? 'Played', pin: w.pin ?? null, proposals: !!w.proposals, public: !!w.public, owner: w.owner ?? null, members: w.members ?? {}, rows, tomb: new Map(), tombBy: new Map(), seq, linkBar: w.linkBar ?? 5000, ticketsPerDay: w.ticketsPerDay ?? 200, imageRoom: w.imageRoom ?? 1024 ** 3 });
  }
  const acc = new Map(Object.entries(accounts).map(([k, v]) => [k, { pin: v.pin ?? null, wrong: new Set(), heldUntil: 0 }]));
  const accOf = (name) => {
    if (!acc.has(name)) acc.set(name, { pin: null, wrong: new Set(), heldUntil: 0 });
    return acc.get(name);
  };
  const idem = new Map();
  const faults = [];
  /** Requests a fault told to land late: carried out when the walk calls `land()`. */
  const late = [];
  const log = [];
  /** Account tokens, by the token: { id, account, client, revoked }. */
  const tokens = new Map();
  /** Keys minted on a token, in order: { id, key, world, account, token, idem, revoked }. */
  const minted = [];
  /** Upload tickets, by token: { world, account, exp, max, spent, key, bytes, reported, removedAt, removalAt }. */
  const tickets = new Map();
  const removals = new Map();
  /** What the media host holds, by object key: { bytes, type, world }. */
  const media = new Map();
  const keel = {
    media,
    tickets,
    /** True: the media host's report of an upload has not reached the server yet. */
    holdReports: false,
    worlds: W,
    keys,
    log,
    tokens,
    minted,
    /** A sign-in's token for an account, as the exchange answers it. */
    newToken(account, client = 'mapper') {
      const n = tokens.size + 1;
      const token = `ow_a_${account.replace(/[^a-z0-9]/gi, '').padEnd(8, 'x')}${String(n).padStart(32, '0')}`;
      tokens.set(token, { id: `tok-${n}`, account, client, revoked: false });
      return { token, id: `tok-${n}` };
    },
    /** The token works no more (it ended by itself): its next call is a 401, its keys stay. */
    endToken(token) {
      const t = tokens.get(token);
      if (t) t.ended = true;
    },
    /** Keys minted and still live. */
    liveKeys() {
      return minted.filter((k) => !k.revoked);
    },
    /** Requests that wrote (or tried to), in order: `${method} ${path}`. */
    writes: [],
    /** PIN checks that counted against an account (a wrong PIN, on a write or on /me). */
    counted: 0,
    fault(f) {
      faults.push(f);
    },
    clearFaults() {
      faults.length = 0;
    },
    /** What was told to land late lands now: the answers nobody hears. */
    land() {
      return late.splice(0).map((go) => go());
    },
    /** A row as keel holds it now (null when deleted or never there). */
    row(world, type, id) {
      const r = W.get(world)?.rows.get(type)?.get(id);
      return r ? structuredClone(r) : null;
    },
    rows(world, type) {
      return [...(W.get(world)?.rows.get(type)?.values() ?? [])].map((r) => structuredClone(r));
    },
    /** A second hand's write, straight into the world: the seq rises, and it is another member's, by another tool. */
    patchDirect(world, type, id, partial) {
      const w = W.get(world);
      const r = w.rows.get(type).get(id);
      Object.assign(r, { changed_by: 'mem-second', changed_client: 'atlas' }, partial, { change_seq: ++w.seq });
      return structuredClone(r);
    },
    deleteDirect(world, type, id) {
      const w = W.get(world);
      const r = w.rows.get(type).get(id);
      if (!r) return;
      w.rows.get(type).delete(id);
      w.tomb.set(id, ++w.seq);
      w.tombBy.set(id, null);
      scrub(w, id);
    },
    handle,
  };

  function json(status, body, headers = {}) {
    return { status, headers: { 'content-type': 'application/json', ...cors, 'access-control-expose-headers': 'Retry-After, RateLimit-Reset, Idempotent-Replay', ...headers }, body: body === null ? '' : JSON.stringify(body) };
  }

  /** A deleted id is made again by a keeper or by the member who deleted it, and by nobody else. */
  const mayPutBack = (k, w, id) => !w.tomb.has(id) || k.kind === 'owner' || k.role === 'co_builder' || (!!k.membership && w.tombBy.get(id) === k.membership);
  const ID_DELETED = (id) => `The element with id ${id} was deleted from this world. Only the world's owner, a co-builder, or the member who deleted it can put it back.`;

  /** What a write leaves on a row of who made it, and with which tool. */
  function stamp(k, req) {
    const name = (req.headers['x-ow-client'] ?? '').trim();
    return { changed_by: k.membership ?? null, changed_client: /^[a-z0-9-]{1,32}$/.test(name) ? name : null };
  }

  /** keel's scrub: every row that names it lets it go, each at a fresh seq (a Pin's element_id too). */
  function scrub(w, id) {
    for (const t of TYPES) {
      const lf = linkFieldsOf(t);
      for (const row of w.rows.get(t).values()) {
        let hit = false;
        for (const [f, d] of Object.entries(lf)) {
          if (d.kind === 'multi_link' && Array.isArray(row[f]) && row[f].includes(id)) {
            row[f] = row[f].filter((x) => x !== id);
            hit = true;
          } else if (d.kind === 'single_link' && row[f] === id) {
            row[f] = null;
            hit = true;
          }
        }
        if (t === 'pin' && row.element_id === id) {
          row.element_id = null;
          row.element_type = null;
          hit = true;
        }
        if (hit) row.change_seq = ++w.seq;
      }
    }
  }

  /** A type's link fields, from the schema: { field: { kind, target } } (a Pin's generic pair is its own rule). */
  function linkFieldsOf(type) {
    const out = {};
    for (const [f, d] of Object.entries(FIELD_SCHEMA[type] ?? {})) if ((d.type === 'single_link' || d.type === 'multi_link') && d.target !== 'any') out[f] = { kind: d.type, target: d.target };
    return out;
  }

  /** The heads of the elements that link to one, each with the fields it does so through. */
  function linkingTo(w, type, id, source) {
    const out = [];
    for (const t of source ? [source] : TYPES) {
      const fields = Object.entries(linkFieldsOf(t)).filter(([, d]) => d.target === type).map(([f]) => f);
      for (const r of w.rows.get(t).values()) {
        const via = fields.filter((f) => [r[f]].flat().includes(id));
        if (t === 'pin' && r.element_type === type && r.element_id === id) via.push('element');
        if (via.length) out.push({ id: r.id, type: t, name: r.name ?? '', via });
      }
    }
    return out;
  }

  /** The first link in `fields` that names an element the world does not hold, as keel refuses it, or null. */
  function badLink(w, type, fields) {
    const lf = linkFieldsOf(type);
    for (const [f, v] of Object.entries(fields)) {
      const d = lf[f];
      if (!d) continue;
      const ids = d.kind === 'multi_link' ? (Array.isArray(v) ? v : []) : v === null || v === undefined || v === '' ? [] : [v];
      for (const id of ids) {
        if (!w.rows.get(d.target)?.has(id)) return json(400, envelope('invalid_link', `${f} references ${d.target} '${id}': no such element in this world, or none you may link to.`, { param: f, target_type: d.target, target_id: id }));
      }
    }
    return null;
  }

  /** A whole-number field the server's column does not take: no whole number, or past 32 bits. */
  const noWhole = (type, f, v) => FIELD_SCHEMA[type]?.[f]?.type === 'integer' && v !== null && !(Number.isInteger(v) && v >= -2147483648 && v <= 2147483647);
  /** The first such field of a write, as it is refused, or null. */
  function badWhole(type, fields) {
    const hit = Object.entries(fields).find(([f, v]) => noWhole(type, f, v));
    return hit ? json(422, envelope('invalid_request', `${hit[0]} must be an integer.`, { param: hit[0] })) : null;
  }

  /** More link ids across a row's lists than the world's bar: keel's 422, nothing saved. */
  function overBar(w, type, row) {
    const lf = linkFieldsOf(type);
    let n = 0;
    for (const [f, d] of Object.entries(lf)) if (d.kind === 'multi_link' && Array.isArray(row[f])) n += row[f].length;
    return n > w.linkBar ? json(422, envelope('invalid_request', `This element would hold more than ${w.linkBar} link ids.`, { limit: 'element_link_ids' })) : null;
  }

  function pinCheck(k, w, sent, { onMe = false } = {}) {
    // The account the PIN is counted on: the owner's for an owner key, the member's own for theirs.
    const a = accOf(k.account);
    const now = Date.now();
    if (a.heldUntil > now) return json(429, envelope('rate_limited', 'Too many wrong PINs.', { param: 'API-Pin' }), { 'retry-after': String(Math.ceil((a.heldUntil - now) / 1000)) });
    const want = k.kind === 'person' ? a.pin : w.pin;
    if (k.kind !== 'person' && !w.pin) return null; // a world with no PIN: whatever is sent passes
    if (sent === undefined || sent === null || sent === '') {
      if (onMe) return null; // an empty PIN is never checked on /me
      return json(401, envelope('invalid_credentials', 'A PIN is required: send it as API-Pin.', { param: 'API-Pin' }));
    }
    if (sent !== want) {
      keel.counted++;
      a.wrong.add(sent);
      if (a.wrong.size >= 10) a.heldUntil = now + 15 * 60_000;
      return json(401, envelope('invalid_credentials', 'Incorrect PIN.', { param: 'API-Pin' }));
    }
    return null;
  }

  /**
   * One request: { method, url, headers (lowercase keys), body (string) } → an answer
   * { status, headers, body }, or { abort: true } (the network failed), or { hang: true } (no answer).
   * A fault { on(req) → bool, then: 'lose' | 'drop' | 'late' | 'hang' | answer | (req) → answer, delayMs } is
   * used once: 'lose' writes and then fails on the way back (the answer is lost, the write landed);
   * 'drop' fails before anything is written; 'late' fails too, and is written at the next `land()`.
   * `until`: a promise the answer is held back for, where a walk waits for something done and not for a time.
   */
  function handle(req) {
    const u = new URL(req.url);
    const m = req.method.toUpperCase();
    const p = u.pathname.replace(/^\/api\/v2/, '');
    const entry = { m, path: p, q: u.search, pin: req.headers['api-pin'] ?? null, key: req.headers['api-key'] ?? null, bearer: (req.headers.authorization ?? '').replace(/^Bearer /, '') || null, ifMatch: req.headers['if-match'] ?? null, idem: req.headers['idempotency-key'] ?? null, body: typeof req.body === 'string' ? req.body : null, at: Date.now() };
    log.push(entry);
    if (m === 'OPTIONS') return { status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: '' };
    const f = faults.findIndex((x) => x.on(entry));
    let fault = null;
    if (f >= 0) [fault] = faults.splice(f, 1);
    if (fault?.then === 'drop') return { abort: true };
    if (fault?.then === 'hang') return { hang: true };
    if (fault?.then === 'late') {
      late.push(() => (u.origin === UPLOAD_ORIGIN ? mediaHost(m, p, req) : route(m, p, u, req, entry)));
      return { abort: true };
    }
    if (fault?.then && typeof fault.then === 'object') return fault.then;
    if (fault && typeof fault.then === 'function') {
      const a = fault.then(entry);
      if (a) return a;
    }
    const answer = u.origin === UPLOAD_ORIGIN ? mediaHost(m, p, req) : route(m, p, u, req, entry);
    if (fault?.then === 'lose') return { abort: true, landed: answer };
    // The front's gateway timing out after keel wrote: the write landed, the answer is a 504 page.
    if (fault?.then === 'gateway') return { status: 504, headers: { 'content-type': 'text/html', ...cors }, body: '<html><body>504 Gateway Time-out</body></html>' };
    if (fault?.until) return { ...answer, until: fault.until };
    return fault?.delayMs ? { ...answer, delayMs: fault.delayMs } : answer;
  }

  /** The account's place in a world: owner, a member at a role, or none. */
  function placeIn(w, accountName) {
    if (!w || !accountName) return null;
    if (w.owner === accountName) return { role: 'owner' };
    const mem = w.members[accountName];
    return mem ? { role: 'collaborator', member_role: mem.role, membership: mem.membership ?? `mem-${accountName}` } : null;
  }

  /** A request on an account token: the account's worlds, a world read on the token, a key's mint, lookup and revoke, the token's own revoke. */
  function account(m, p, u, req, bearer) {
    const t = bearer ? tokens.get(bearer) : null;
    if (!t || t.revoked || t.ended) return json(401, envelope(t ? 'key_revoked' : 'invalid_credentials', 'This token works no more.'));
    if (m !== 'GET') keel.writes.push(`${m} ${p}`);
    const parts = p.split('/').filter(Boolean);
    if (parts[0] === 'account' && parts[1] === 'tokens' && parts[2] && m === 'DELETE') {
      // Any of the account's own tokens, this one included; another account's is the one 404.
      const hit = [...tokens.entries()].find(([, o]) => o.id === decodeURIComponent(parts[2]) && o.account === t.account);
      if (!hit) return json(404, envelope('not_found', 'No such token.'));
      const [gone, row] = hit;
      const wasLive = !row.revoked && !row.ended;
      row.revoked = true;
      // Its unkept keys: another live token of the same client takes them (only from a token live until
      // now, and never a bound key), else they go with it.
      const heir = wasLive ? [...tokens.entries()].find(([, o]) => o !== row && !o.revoked && !o.ended && o.account === row.account && o.client === row.client) : null;
      for (const k of minted) {
        if (k.token !== gone || k.revoked || k.keep) continue;
        if (heir && !k.bound) k.token = heir[0];
        else {
          k.revoked = true;
          keys[k.key].revoked = true;
        }
      }
      return json(204, null);
    }
    if (parts[0] === 'account' && parts[1] === 'worlds' && !parts[2] && m === 'POST') {
      const body = JSON.parse(req.body ?? '{}');
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (!name || name.length > 255) return json(422, envelope('invalid_request', 'name must be 1 to 255 characters.', { param: 'name' }));
      const ikey = req.headers['idempotency-key'];
      const slot = ikey ? `${t.account}|worlds|${ikey}` : null;
      const a = accOf(t.account);
      const pin = body.pin === undefined || body.pin === null ? null : String(body.pin);
      if (!a.pin && (!pin || !/^[1-9]\d{3}$/.test(pin))) return json(422, envelope('invalid_request', 'This account has no PIN yet: send one, 1000 to 9999.', { param: 'pin' }));
      if (a.pin && pin && pin !== a.pin) return json(401, envelope('invalid_credentials', 'Incorrect PIN.', { param: 'pin' }));
      if (slot && idem.has(slot)) {
        const had = idem.get(slot);
        if (had.bytes !== req.body) return json(409, envelope('idempotency_error', 'This Idempotency-Key was used with another body.'));
        return json(201, had.row, { 'idempotent-replay': 'true' });
      }
      if (!a.pin) a.pin = pin;
      const id = crypto.randomUUID();
      const rows = new Map(TYPES.map((ty) => [ty, new Map()]));
      W.set(id, { id, name, pin: a.pin, proposals: false, public: false, owner: t.account, members: {}, rows, tomb: new Map(), tombBy: new Map(), seq: 100, linkBar: 5000, ticketsPerDay: 200, imageRoom: 1024 ** 3 });
      const key = `ow_w_made${id.replaceAll('-', '')}`;
      keys[key] = { world: id, scope: 'write', kind: 'owner', role: 'owner', account: t.account, membership: null };
      const row = { id, name, role: 'owner', public_read: false, keys: [{ name: body.key_name ?? '', last4: key.slice(-4), scope: 'WRITE', revoked: false, ended: false }] };
      if (slot) idem.set(slot, { bytes: req.body, row });
      return json(201, { ...row, key });
    }
    if (parts[0] === 'account' && parts[1] === 'worlds' && !parts[2]) {
      const rows = [];
      for (const w of W.values()) {
        const at = placeIn(w, t.account);
        if (at) rows.push({ id: w.id, name: w.name, role: at.role, ...(at.member_role ? { member_role: at.member_role } : {}), public_read: !!w.public, keys: [] });
      }
      return json(200, { data: rows });
    }
    if (parts[0] === 'account' && parts[1] === 'worlds' && parts[3] === 'keys') {
      const w = W.get(decodeURIComponent(parts[2]));
      const at = placeIn(w, t.account);
      if (!at) return json(404, envelope('not_found', 'World not found.'));
      if (m === 'POST' && !parts[4]) {
        const body = JSON.parse(req.body ?? '{}');
        const scope = body.scope === 'read' ? 'read' : 'write';
        for (const f of ['keep', 'bound']) if (f in body && typeof body[f] !== 'boolean') return json(422, envelope('invalid_request', `${f} must be true or false.`, { param: f }));
        if (body.keep === true && body.bound === true) return json(422, envelope('invalid_request', 'A key is kept or bound to its token, not both: send one of keep and bound as true.', { param: 'bound' }));
        if (at.role !== 'owner' && scope === 'write' && !accOf(t.account).pin) return json(409, envelope('pin_required', 'Set an account PIN first: a write key for a membership needs one.'));
        const n = minted.length + 1;
        const id = `key-${n}`;
        const key = `ow_${scope === 'write' ? 'w' : 'r'}_minted${String(n).padStart(30, '0')}`;
        const person = at.role !== 'owner';
        keys[key] = { world: w.id, scope, kind: person ? 'person' : 'owner', role: person ? at.member_role : 'owner', account: t.account, membership: person ? at.membership : null };
        minted.push({ id, key, world: w.id, account: t.account, token: bearer, idem: req.headers['idempotency-key'] ?? null, revoked: false, keep: !!body.keep, bound: !!body.bound, scope, name: typeof body.name === 'string' ? body.name : null });
        return json(201, { id, name: body.name ?? '', last4: key.slice(-4), scope: scope.toUpperCase(), last_used_at: null, revoked: false, ended: false, key, kept: !!body.keep, bound: !!body.bound });
      }
      if (m === 'GET' && parts[4] === 'made') {
        const want = u.searchParams.get('key');
        const k = minted.find((x) => x.world === w.id && x.account === t.account && want && x.idem === want);
        if (!k) return json(404, envelope('not_found', 'Not found.'));
        return json(200, { id: k.id, name: '', last4: k.key.slice(-4), scope: k.scope.toUpperCase(), last_used_at: null, revoked: k.revoked, ended: !k.keep && !!tokens.get(k.token)?.ended, kept: k.keep, bound: k.bound });
      }
      if (m === 'DELETE' && parts[4]) {
        const k = minted.find((x) => x.world === w.id && x.id === decodeURIComponent(parts[4]) && (at.role === 'owner' || x.account === t.account));
        if (!k) return json(404, envelope('not_found', 'No such key.'));
        k.revoked = true;
        keys[k.key].revoked = true;
        return json(204, null);
      }
      return json(405, envelope('method_not_allowed', 'Not here.'));
    }
    // A world read on the token: its owner or a member, as the owner reads it here (no slices played).
    const world = u.searchParams.get('world');
    const w = W.get(world);
    const at = placeIn(w, t.account);
    if (!at) return json(404, envelope('not_found', 'World not found.'));
    if (m !== 'GET') return json(403, envelope('permission_error', 'A token reads a world; its writes go on a world key.'));
    return route(m, p, u, { ...req, headers: { ...req.headers, authorization: undefined } }, null, { world: w.id });
  }

  /** The media host: it knows tickets, never a key. Its errors are `{ error: code, ... }`. */
  function mediaHost(m, p, req) {
    const say = (status, body) => json(status, body, { 'cache-control': 'no-store' });
    if (p !== '/v1/upload' && p !== '/v1/remove') return say(404, { error: 'not_found' });
    if (m !== 'POST') return say(405, { error: 'method_not_allowed' });
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) return say(401, { error: 'ticket_required' });
    const t = (p === '/v1/upload' ? tickets : removals).get(token);
    if (!t) return say(401, { error: 'ticket_invalid' });
    if (t.exp * 1000 + 60_000 < Date.now()) return say(401, { error: 'ticket_expired' });
    keel.writes.push(`POST ${p}`);
    if (p === '/v1/remove') {
      const o = media.get(t.key);
      if (!o) return say(404, { error: 'not_found', key: t.key });
      if (o.world !== t.world) return say(403, { error: 'not_removable', key: t.key });
      if (t.spent) return say(401, { error: 'ticket_used' });
      t.spent = true;
      media.delete(t.key);
      t.row.removedAt = Date.now();
      return say(200, { removed: t.key, bytes: o.bytes, cache: 'may_linger' });
    }
    const body = typeof req.body === 'string' ? new TextEncoder().encode(req.body) : req.body ?? new Uint8Array();
    if (!body.length) return say(411, { error: 'content_length_required' });
    if (body.length > Math.min(MEDIA_MAX, t.max)) return say(413, { error: 'too_large', max_bytes: Math.min(MEDIA_MAX, t.max), got: body.length });
    const ext = sniff(body);
    if (!ext) return say(415, { error: 'unsupported_type', accepted: ['webp', 'png', 'jpg', 'avif'] });
    const prefix = `u/${t.world}/`;
    const key = (req.headers['x-key'] ?? '').trim().replace(/^\/+/, '') || `${prefix}${crypto.randomUUID()}.${ext}`;
    const got = key.split('.').pop();
    const bad = key.length > 200 || !OBJECT_KEY.test(key) || key.includes('..') || (got !== ext && !(ext === 'jpg' && got === 'jpeg')) || !key.startsWith(prefix);
    if (bad) return say(400, { error: 'bad_key', key, reason: 'the name does not fit the ticket or the bytes' });
    const url = `${MEDIA_ORIGIN}/${key}`;
    if (media.has(key)) return say(409, { error: 'exists', key, url, note: 'media keys are append-only; choose a new name' });
    if (t.spent) return say(401, { error: 'ticket_used', note: 'one upload per ticket; request another' });
    t.spent = true;
    const type = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', avif: 'image/avif' }[ext];
    media.set(key, { bytes: body.length, type, world: t.world, body });
    Object.assign(t, { key, bytes: body.length, reported: !keel.holdReports });
    return say(201, { url, key, bytes: body.length, type, etag: String(media.size) });
  }

  /** Tickets to upload and to remove a picture, for a write key whose PIN was taken. */
  function mediaRoute(m, parts, req, k, w) {
    if (m !== 'POST') return json(405, envelope('method_not_allowed', 'Not here.'));
    const now = Date.now();
    const mine = k.kind === 'owner' ? w.owner ?? k.account : k.account;
    const rows = [...tickets.values()];
    if (parts[1] === 'ticket') {
      const used = rows.filter((t) => t.account === mine && t.reported && !t.removedAt).reduce((n, t) => n + t.bytes, 0);
      const left = w.imageRoom - used;
      if (left < 1) return json(403, envelope('storage_full', 'This account has used all of its image storage.', { type: 'permission_error' }));
      const today = rows.filter((t) => t.world === w.id && t.at > now - 86_400_000);
      if (today.length >= w.ticketsPerDay) return json(429, envelope('quota_exceeded', 'This world has reached its daily image upload limit.'), { 'retry-after': String(Math.max(1, Math.ceil((today[0]?.at ?? now) / 1000 + 86_400 - now / 1000))) });
      const token = `v1.${crypto.randomUUID()}.played`;
      const exp = Math.floor(now / 1000) + TICKET_MS / 1000;
      const max = Math.min(MEDIA_MAX, left);
      tickets.set(token, { world: w.id, account: mine, at: now, exp, max, spent: false, key: null, bytes: 0, reported: false, removedAt: null, removalAt: null });
      return json(201, { ticket: token, upload_url: `${UPLOAD_ORIGIN}/v1/upload`, prefix: `u/${w.id}/`, max_bytes: max, exp, uses: 1, issued_to: { account: mine, membership: k.kind === 'owner' ? null : k.membership ?? null } }, { 'cache-control': 'no-store' });
    }
    if (parts[1] === 'remove-ticket') {
      let key;
      try {
        key = JSON.parse(req.body ?? '').key;
      } catch {
        key = null;
      }
      if (typeof key !== 'string' || !key || key.length > 512) return json(422, envelope('invalid_request', 'key must be an image’s object key.', { param: 'key' }));
      const none = json(404, envelope('not_found', 'No image under this key that can be removed in this world.'));
      if (!key.startsWith(`u/${w.id}/`) || key === `u/${w.id}/`) return none;
      const under = rows.filter((t) => t.world === w.id && t.key === key && t.reported);
      const row = under.filter((t) => !t.removedAt).pop();
      if (!row) {
        // Any open ticket of the caller's not yet reported may be this picture: which name it took is not known.
        const open = rows.some((t) => t.world === w.id && !t.reported && t.exp * 1000 > now && (k.kind === 'owner' || t.account === mine));
        if (!under.length && open) return json(409, envelope('upload_pending', 'No image under this key yet, but an upload in this world is not yet recorded.'), { 'retry-after': '2' });
        return none;
      }
      if (k.kind !== 'owner' && row.account !== mine) return json(403, envelope('permission_error', 'Only the image’s uploader or the world’s owner can remove it.'));
      if (row.removalAt !== null && now - row.removalAt < TICKET_MS) return json(409, envelope('removal_in_flight', 'A removal ticket for this image was issued less than 10 minutes ago.'), { 'retry-after': String(Math.ceil((row.removalAt + TICKET_MS - now) / 1000)) });
      const token = `d1.${crypto.randomUUID()}.played`;
      const exp = Math.floor(now / 1000) + TICKET_MS / 1000;
      row.removalAt = now;
      removals.set(token, { world: w.id, key, exp, spent: false, row });
      let referenced = 0;
      for (const table of w.rows.values()) for (const r of table.values()) if (typeof r.image_url === 'string' && r.image_url.endsWith(`/${key}`)) referenced++;
      return json(200, { ticket: token, remove_url: `${UPLOAD_ORIGIN}/v1/remove`, exp, key, referenced }, { 'cache-control': 'no-store' });
    }
    return json(404, envelope('not_found', 'Not here.'));
  }

  /** The whole batch refused, before a row is looked at. */
  const refuseAll = (message, param) => json(422, envelope('invalid_request', message, param ? { param } : {}));

  /** One row's own faults, before anything is written: its type, its fields, its name, its pair. */
  function rowFault(it) {
    const bad = (message, param) => ({ status: 422, code: 'invalid_request', message, param });
    if (!it || typeof it !== 'object' || Array.isArray(it)) return bad('Each item must be an object.');
    if (!TYPES.includes(it.type)) return bad(`Unknown element type: '${it.type}'.`, 'type');
    const e = it.element;
    if (!e || typeof e !== 'object' || Array.isArray(e)) return bad('item.element must be an object.', 'element');
    const schema = FIELD_SCHEMA[it.type];
    for (const [f, v] of Object.entries(e)) {
      if (f === 'id' || /^(x_|atlas_|shadow_)/.test(f) || ['world', 'type', 'created_at', 'updated_at', 'change_seq', 'hidden'].includes(f)) continue;
      if (extraFields[it.type]?.includes(f)) continue;
      if (!schema[f]) return bad(`Unknown field: ${f}`, f);
      if (noWhole(it.type, f, v)) return bad(`${f} must be an integer.`, f);
    }
    if (it.type === 'pin' && !e.element_type !== !e.element_id) return bad('element_type and element_id must be set together.', e.element_type ? 'element_id' : 'element_type');
    if (!('name' in e)) return bad('name is required.', 'name');
    return null;
  }

  /** The ids a row links to, as `type:id`. */
  function linksOf(it) {
    const out = [];
    for (const [f, d] of Object.entries(linkFieldsOf(it.type))) for (const id of [it.element[f]].flat()) if (id) out.push({ f, t: d.target, id });
    if (it.type === 'pin' && it.element.element_id) out.push({ f: 'element_id', t: it.element.element_type, id: it.element.element_id });
    return out;
  }

  /** The id is held: by which row of which world, whatever its type. */
  function holderOf(id) {
    for (const w of W.values()) for (const [t, table] of w.rows) if (table.has(id)) return { world: w.id, type: t };
    return null;
  }

  function bulk(u, req, k, w) {
    const names = [...u.searchParams.keys()].filter((n) => n !== 'world');
    if (names.length) return refuseAll(`Unknown query parameter '${names[0]}'.`, names[0]);
    const raw = req.body ?? '';
    if (new TextEncoder().encode(raw).length > BODY_MAX) return json(413, envelope('payload_too_large', 'Request body too large: keep it under 2.5 MB.', { type: 'api_error' }));
    if (!raw) return refuseAll('Request body required.');
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return refuseAll('Body is not valid JSON.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return refuseAll('Body must be a JSON object.');
    const unknown = Object.keys(body).filter((n) => !['items', 'atomic', 'create_only'].includes(n));
    if (Array.isArray(body.items)) body.items.forEach((it, i) => it && typeof it === 'object' && unknown.push(...Object.keys(it).filter((n) => n !== 'type' && n !== 'element').map((n) => `items[${i}].${n}`)));
    if (unknown.length) return refuseAll(`Unknown key '${unknown[0]}'.`, unknown[0]);
    const ikey = req.headers['idempotency-key'];
    const slot = ikey ? `${req.headers['api-key']}|${ikey}` : null;
    if (slot && idem.has(slot)) {
      const kept = idem.get(slot);
      if (kept.bytes !== raw) return json(409, envelope('idempotency_error', 'This Idempotency-Key was used with another body.'));
      return { ...kept.answer, headers: { ...kept.answer.headers, 'idempotent-replay': 'true' } };
    }
    if (!Array.isArray(body.items)) return refuseAll('items must be an array.', 'items');
    if (body.items.length > BULK_MAX) return refuseAll(`Too many items: ${body.items.length} (max ${BULK_MAX}).`, 'items');
    if (![undefined, null, true, false].includes(body.create_only)) return refuseAll('create_only must be true, false or null.', 'create_only');
    const createOnly = body.create_only === true;
    const items = body.items.map((it) => ({ it, id: it?.element?.id ?? null, fault: rowFault(it), done: null }));

    // The links, until no more rows fall: a link holds when the world has its target, or a row still standing does.
    for (let fell = true; fell; ) {
      fell = false;
      const standing = new Set(items.filter((x) => !x.fault && x.id).map((x) => `${x.it.type}:${x.id}`));
      for (const x of items) {
        if (x.fault) continue;
        const dead = linksOf(x.it).find((l) => !w.rows.get(l.t)?.has(l.id) && !standing.has(`${l.t}:${l.id}`));
        if (!dead) continue;
        x.fault = { status: 400, code: 'invalid_link', message: `${dead.f} references ${dead.t} '${dead.id}': no such element in this world, or none you may link to.`, param: dead.f, target_type: dead.t, target_id: dead.id };
        fell = true;
      }
    }

    // The rows still standing are written one by one; `undo` takes them all back.
    const undo = [];
    const seq0 = w.seq;
    const now = new Date().toISOString();
    for (const x of items) {
      if (x.fault) continue;
      const { type, element } = x.it;
      const table = w.rows.get(type);
      const id = x.id ?? crypto.randomUUID();
      const holder = holderOf(id);
      const over = holder && !createOnly && holder.world === w.id && holder.type === type;
      if (holder && !over) {
        const message = holder.world !== w.id ? `An element with id ${id} already exists in another world.` : holder.type === type ? `An element with id ${id} already exists. Use PUT to upsert, or POST without an id.` : `An element with id ${id} already exists as a ${holder.type} in this world.`;
        x.fault = { status: 409, code: 'id_conflict', message, param: 'id' };
        continue;
      }
      if (!holder && !mayPutBack(k, w, id)) {
        x.fault = { status: 409, code: 'id_deleted', message: ID_DELETED(id), param: 'id' };
        continue;
      }
      const old = table.get(id);
      if (old && k.kind === 'person' && k.role === 'contributor' && old.created_by !== k.membership) {
        x.fault = { status: 403, code: 'not_author', message: 'Only its author may change this.' };
        continue;
      }
      if (old && k.kind === 'agent' && w.proposals) {
        x.done = { status: 202, id, proposal: { id: crypto.randomUUID(), element: id, fields: element } };
        continue;
      }
      const tomb = w.tomb.get(id);
      undo.push(() => {
        if (old) table.set(id, old);
        else table.delete(id);
        if (tomb !== undefined) w.tomb.set(id, tomb);
      });
      const row = { ...element, id, type, change_seq: ++w.seq, created_by: old ? old.created_by : k.membership ?? null, ...stamp(k, req) };
      if (!old && k.kind === 'agent') row.x_review_proposed = { by: k.membership };
      table.set(id, row);
      w.tomb.delete(id);
      x.done = { status: old ? 200 : 201, id, created_at: now, updated_at: now };
    }
    const errors = items.some((x) => x.fault);
    if (body.atomic && errors) {
      for (const back of undo.reverse()) back();
      w.seq = seq0;
    } else {
      // A row that was never there leaves no link to it behind.
      for (const x of items) if (x.fault && x.id && x.fault.status !== 400 && !w.rows.get(x.it?.type)?.has(x.id)) scrub(w, x.id);
    }
    const answer = json(200, { errors, items: items.map((x) => (x.fault ? { status: x.fault.status, id: x.id, error: { ...x.fault, status: undefined, type: 'invalid_request' } } : x.done)) });
    if (slot) idem.set(slot, { bytes: raw, answer, inFlight: false });
    return answer;
  }

  function route(m, p, u, req, entry, reader = null) {
    const key = req.headers['api-key'];
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '') || null;
    if (bearer || p.startsWith('/account/')) return account(m, p, u, req, bearer);
    const k = key ? keys[key] : null;
    if (key && !k) return json(401, envelope('invalid_credentials', 'Invalid API key.'));
    if (k?.revoked) return json(401, envelope('key_revoked', 'This key was revoked.'));
    const worldId = k?.world ?? reader?.world ?? u.searchParams.get('world');
    const w = W.get(worldId);
    if (!w) return json(404, envelope('not_found', 'World not found.'));
    const parts = p.split('/').filter(Boolean);
    if (m !== 'GET') keel.writes.push(`${m} ${p}`);

    if (parts[0] === 'me') {
      if (!k) return json(401, envelope('invalid_credentials', 'A key is required.'));
      if (k.scope === 'write' && req.headers['api-pin'] !== undefined) {
        const refused = pinCheck(k, w, req.headers['api-pin'], { onMe: true });
        if (refused) return refused;
      }
      return json(200, { world: { id: w.id, name: w.name }, scope: k.scope, kind: k.kind, role: k.role, membership: k.membership ?? null, character: null, lenses: [], lenses_from: 'none' });
    }
    if (parts[0] === 'world') {
      // A world read with no key and no token: only a public one answers.
      if (!k && !reader && !w.public) return json(404, envelope('not_found', 'World not found.'));
      const types = {};
      for (const t of TYPES) types[t] = w.rows.get(t).size;
      return json(200, { ...w.says, id: w.id, name: w.name, public_read: !!w.public, counts: { total: Object.values(types).reduce((a, b) => a + b, 0), types } });
    }
    if (parts[0] === 'media' || parts[0] === 'bulk') {
      if (!k) return json(401, envelope('invalid_credentials', 'A key is required.'));
      if (k.scope !== 'write') return json(403, envelope('permission_error', 'This key reads only.'));
      const wrong = pinCheck(k, w, req.headers['api-pin']);
      if (wrong) return wrong;
      return parts[0] === 'media' ? mediaRoute(m, parts, req, k, w) : m === 'POST' ? bulk(u, req, k, w) : json(405, envelope('method_not_allowed', 'Not here.'));
    }
    const type = parts[0];
    if (!TYPES.includes(type)) return json(404, envelope('not_found', 'No such type.'));
    const table = w.rows.get(type);
    const id = parts[1] ?? null;

    if (m === 'GET') {
      // A stranger is not told who wrote what.
      const seen = (r) => (k || reader ? r : { ...r, created_by: undefined, changed_by: undefined, changed_client: undefined });
      if (!k && !w.public && !reader) return json(404, envelope('not_found', 'World not found.'));
      if (id) {
        const r = table.get(id);
        if (r && parts[2] === 'backlinks') return json(200, { data: linkingTo(w, type, id, u.searchParams.get('source_type')), has_more: false, next_cursor: null });
        if (r) return json(200, seen(r));
        if (w.tomb.has(id)) return json(410, { ...envelope('gone', 'This element was deleted.'), change_seq: w.tomb.get(id) });
        return json(404, envelope('not_found', 'Not found.'));
      }
      let list = [...table.values()];
      const ids = u.searchParams.get('ids');
      if (ids && ids.split(',').length > IDS_MAX) return json(422, envelope('invalid_request', `ids takes at most ${IDS_MAX} ids.`, { param: 'ids' }));
      if (ids) list = list.filter((r) => ids.split(',').includes(r.id));
      const mapF = u.searchParams.get('map');
      if (mapF) list = list.filter((r) => r.map === mapF);
      const zoneF = u.searchParams.get('zone');
      if (zoneF && type === 'marker') list = list.filter((r) => r.zone === zoneF);
      const el = u.searchParams.get('element');
      if (el) list = list.filter((r) => r.element_id === el);
      if (u.searchParams.get('expand') === 'map') list = list.map((r) => ({ ...r, map: r.map ? { id: r.map, name: w.rows.get('map').get(r.map)?.name ?? null } : null }));
      // Pages of at most 1,000, as asked; the cursor is this server's own.
      const from = Number(u.searchParams.get('cursor') ?? 0);
      const to = from + Math.min(1000, Number(u.searchParams.get('limit')) || 1000);
      return json(200, { data: list.slice(from, to).map(seen), has_more: to < list.length, next_cursor: to < list.length ? String(to) : null });
    }

    // A write.
    if (!k) return json(401, envelope('invalid_credentials', 'A key is required.'));
    if (k.scope !== 'write') return json(403, envelope('permission_denied', 'This key reads only.'));
    const refused = pinCheck(k, w, req.headers['api-pin']);
    if (refused) return refused;

    if (m === 'POST' && !id) {
      const bytes = req.body ?? '';
      const ikey = req.headers['idempotency-key'];
      const slot = ikey ? `${key}|${ikey}` : null;
      if (slot && idem.has(slot)) {
        const kept = idem.get(slot);
        if (kept.bytes !== bytes) return json(409, envelope('idempotency_error', 'This Idempotency-Key was used with another body.'));
        if (kept.inFlight) return json(409, envelope('idempotency_in_flight', 'A request with this key is still running.'), { 'retry-after': '1' });
        return { ...kept.answer, headers: { ...kept.answer.headers, 'idempotent-replay': 'true' } };
      }
      let body;
      try {
        body = JSON.parse(bytes);
      } catch {
        return json(400, envelope('invalid_json', 'Not JSON.'));
      }
      for (const f of Object.keys(body)) {
        if (DROPPED.has(f)) delete body[f];
        else if (REFUSED.has(f) || !(f === 'id' || f === 'hidden' || /^(x|atlas|shadow)_/.test(f) || f in FIELD_SCHEMA[type] || extraFields[type]?.includes(f))) return json(422, envelope('invalid_request', REFUSED.has(f) ? `${f} is read-only.` : `Unknown field: ${f}`, { param: f }));
      }
      if (!('name' in body)) return json(422, envelope('invalid_request', 'name is required.', { param: 'name' }));
      const far = badWhole(type, body);
      if (far) return far;
      const hide = body.hidden ?? false;
      delete body.hidden;
      if (typeof hide !== 'boolean') return json(422, envelope('invalid_request', 'hidden must be true or false.', { param: 'hidden' }));
      if (hide && k.kind !== 'owner' && k.role !== 'co_builder') return json(403, envelope('hidden_not_allowed', 'Only the world’s owner and its co-builders can create an element hidden.'));
      const nid = body.id ?? crypto.randomUUID();
      if ([...W.values()].some((x) => TYPES.some((t) => x.rows.get(t).has(nid)))) return json(409, envelope('id_conflict', 'An element with this id exists.'));
      if (!mayPutBack(k, w, nid)) return json(409, envelope('id_deleted', ID_DELETED(nid), { param: 'id' }));
      if (type === 'pin') {
        if (body.map && !w.rows.get('map').has(body.map)) return json(400, envelope('invalid_link', 'No such map.', { param: 'map' }));
        const et = typeof body.element_type === 'string' ? body.element_type : null;
        if (body.element_id && (!et || !w.rows.get(et)?.has(body.element_id))) return json(400, envelope('invalid_link', 'No such element.', { param: 'element_id' }));
      } else {
        const bad = badLink(w, type, body);
        if (bad) return bad;
      }
      const row = { ...body, id: nid, type, change_seq: ++w.seq, created_by: k.membership ?? null, ...stamp(k, req), ...(hide ? { hidden: true } : {}) };
      if (k.kind === 'agent') row.x_review_proposed = { by: k.membership };
      table.set(nid, row);
      const answer = json(201, row);
      if (slot) idem.set(slot, { bytes, answer, inFlight: false });
      return answer;
    }
    if (!id) return json(405, envelope('method_not_allowed', 'Not here.'));
    const r = table.get(id);
    if (k.kind === 'person' && k.role === 'contributor' && r && r.created_by !== k.membership) return json(403, envelope('not_author', 'Only its author may change this.'));
    const im = req.headers['if-match'];
    const want = im ? Number(String(im).replace(/^"|"$/g, '')) : null;
    if (m === 'POST' && parts[2] === 'links' && parts[3]) {
      // The links route: an atomic merge on one list, If-Match first, then the targets, then the bar.
      const field = decodeURIComponent(parts[3]);
      if (linkFieldsOf(type)[field]?.kind !== 'multi_link') return json(422, envelope('invalid_request', `Unknown or non-list link field: ${field}`, { param: field }));
      if (!r) return json(404, envelope('not_found', 'Not found.'));
      if (want !== null && want !== r.change_seq) return json(412, { ...envelope('precondition_failed', 'The element changed since that seq.'), current: r });
      const edit = JSON.parse(req.body ?? '{}');
      const add = Array.isArray(edit.add) ? edit.add : [];
      const remove = new Set(Array.isArray(edit.remove) ? edit.remove : []);
      const bad = badLink(w, type, { [field]: add });
      if (bad) return bad;
      if (k.kind === 'agent' && w.proposals) return json(202, { proposal: { id: crypto.randomUUID(), element: id, fields: { [field]: add } } });
      const list = (Array.isArray(r[field]) ? r[field] : []).filter((x) => !remove.has(x));
      for (const a of add) if (!list.includes(a)) list.push(a);
      const over = overBar(w, type, { ...r, [field]: list });
      if (over) return over;
      Object.assign(r, { [field]: list, ...stamp(k, req), change_seq: ++w.seq });
      return json(200, r);
    }
    if (m === 'PATCH') {
      // keel: a patch of an id not live is 404, deleted or never there.
      if (!r) return json(404, envelope('not_found', 'Not found.'));
      if (want !== null && want !== r.change_seq) return json(412, { ...envelope('precondition_failed', 'The element changed since that seq.'), current: r });
      const partial = JSON.parse(req.body ?? '{}');
      if (type === 'pin' && ('element_type' in partial || 'element_id' in partial)) {
        const lacking = ['element_type', 'element_id'].find((f) => !(f in partial)) ?? (!partial.element_type === !partial.element_id ? null : partial.element_type ? 'element_id' : 'element_type');
        if (lacking) return json(422, envelope('invalid_request', 'element_type and element_id must be set together.', { param: lacking }));
      }
      const bad = badWhole(type, partial) ?? badLink(w, type, partial);
      if (bad) return bad;
      if (k.kind === 'agent' && w.proposals) return json(202, { proposal: { id: crypto.randomUUID(), element: id, fields: partial } });
      const over = overBar(w, type, { ...r, ...partial });
      if (over) return over;
      for (const f of DROPPED) delete partial[f];
      Object.assign(r, partial, stamp(k, req), { change_seq: ++w.seq });
      return json(200, r);
    }
    if (m === 'DELETE') {
      // keel: a delete of an id not live is the no-op 204, whatever the tag.
      if (!r) return json(204, null);
      if (want !== null && want !== r.change_seq) return json(412, { ...envelope('precondition_failed', 'The element changed since that seq.'), current: r });
      if (k.kind === 'agent' && w.proposals) return json(403, envelope('proposed_only', 'A seat may not delete here.'));
      table.delete(id);
      w.tomb.set(id, ++w.seq);
      w.tombBy.set(id, k.membership ?? null);
      scrub(w, id);
      return json(204, null);
    }
    return json(405, envelope('method_not_allowed', 'Not here.'));
  }

  return keel;
}

/** A fetch that answers from the played keel (for the unit tests): an abort is a network failure. */
export function keelFetch(keel, { onLanded } = {}) {
  return async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url ?? String(input);
    const headers = {};
    const h = init.headers ?? {};
    if (h instanceof Headers) h.forEach((v, k) => (headers[k.toLowerCase()] = v));
    else for (const [k, v] of Object.entries(h)) headers[k.toLowerCase()] = v;
    const body = init.body instanceof Blob ? new Uint8Array(await init.body.arrayBuffer()) : init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : init.body ?? null;
    const a = keel.handle({ method: init.method ?? 'GET', url, headers, body });
    if (a.abort) {
      if (a.landed) onLanded?.(a.landed);
      throw new TypeError('Failed to fetch');
    }
    if (a.hang) {
      return new Promise((_, rej) => init.signal?.addEventListener('abort', () => rej(init.signal.reason ?? new DOMException('aborted', 'AbortError'))));
    }
    if (a.until) await a.until;
    if (a.delayMs) await new Promise((r) => setTimeout(r, a.delayMs));
    return new Response(a.status === 204 ? null : a.body, { status: a.status, headers: a.headers });
  };
}

/** Route www.onlyworlds.com through the played keel in a Playwright context. */
export async function routeKeel(ctx, keel, { origin = 'https://www.onlyworlds.com', other } = {}) {
  await ctx.route(`${UPLOAD_ORIGIN}/**`, async (route) => {
    const req = route.request();
    const a = keel.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postDataBuffer() });
    if (a.abort) return route.abort('failed').catch(() => {});
    if (a.hang) return;
    if (a.until) await a.until;
    return route.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
  });
  await ctx.route(`${origin}/**`, async (route) => {
    const req = route.request();
    const a = keel.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
    const fallback = other ? await other(route, a) : false;
    if (fallback) return;
    if (a.abort) return route.abort('failed').catch(() => {});
    if (a.hang) return;
    const go = () => route.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
    if (a.until) void a.until.then(go);
    else if (a.delayMs) setTimeout(go, a.delayMs);
    else return go();
  });
}
