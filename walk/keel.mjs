// A played keel for a world's writes, in memory: the rules a board's writes meet on the real server,
// as keel's origin/main has them. The walks route www.onlyworlds.com through it (walk/board.mjs,
// walk/live-board.mjs with LIVE_PLAYED=1) and the unit tests call it through a fetch of their own.
//   - every row served carries `change_seq`, a whole number that rises on every write to the world;
//   - If-Match is a quoted seq; a stale one is 412 `precondition_failed` with `current` beside it;
//   - DELETE of a Pin not live (never there, or deleted) is the no-op 204; PATCH of one is 404; GET of
//     a deleted one is 410, with its `change_seq` beside the envelope;
//   - a create keeps a client id; a live holder of that id, of any type or world, is 409 `id_conflict`, and
//     a deleted element's id is free again (its next delete answers by the newer seq);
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
//   - a seeded row may carry `x_review_proposed` (an element an AI seat proposed), served as it is.
// For a sign-in (an account token, `Authorization: Bearer ow_a_...`):
//   - GET /account/worlds lists the worlds the account owns or is a member of, each row with `role`
//     (owner or collaborator) and, for a member, `member_role`; a world is read on the token with
//     `?world=` by its owner or a member;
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
// Faults are queued by the walk: `keel.fault({ on, then })`, used once each (see `handle`).

import { FIELD_SCHEMA } from '@onlyworlds/sdk';

const TYPES = ['ability', 'character', 'collective', 'construct', 'creature', 'event', 'family', 'institution', 'language', 'law', 'location', 'map', 'marker', 'narrative', 'object', 'phenomenon', 'pin', 'relation', 'species', 'title', 'trait', 'zone'];

/** Keys a create may carry and keel leaves out, and those it refuses by name. */
const DROPPED = new Set(['world', 'created_by', 'changed_by', 'changed_via', 'changed_client', 'doors']);
const REFUSED = new Set(['created_at', 'updated_at', 'change_seq', 'known_of', 'x_served_trimmed']);

const envelope = (code, message, extra = {}) => ({ error: { code, message, type: code, ...extra } });

/**
 * worlds: [{ id, name, pin, proposals, owner, members: { account: { role, membership } }, rows: { type: [row] } }]
 * keys:   { key: { world, scope, kind, role, account, membership } }
 * accounts: { account: { pin } }  (a person's own PIN; an owner's account holds the wall's count)
 */
export function playedKeel({ worlds = [], keys = {}, accounts = {}, cors = { 'access-control-allow-origin': '*' } } = {}) {
  const W = new Map();
  for (const w of worlds) {
    const rows = new Map();
    let seq = w.seqStart ?? 100;
    for (const t of TYPES) rows.set(t, new Map());
    for (const [t, list] of Object.entries(w.rows ?? {})) for (const r of list) rows.get(t).set(r.id, { ...r, type: t, change_seq: r.change_seq ?? ++seq });
    W.set(w.id, { id: w.id, name: w.name ?? 'Played', pin: w.pin ?? null, proposals: !!w.proposals, public: !!w.public, owner: w.owner ?? null, members: w.members ?? {}, rows, tomb: new Map(), seq, linkBar: w.linkBar ?? 5000 });
  }
  const acc = new Map(Object.entries(accounts).map(([k, v]) => [k, { pin: v.pin ?? null, wrong: new Set(), heldUntil: 0 }]));
  const accOf = (name) => {
    if (!acc.has(name)) acc.set(name, { pin: null, wrong: new Set(), heldUntil: 0 });
    return acc.get(name);
  };
  const idem = new Map();
  const faults = [];
  const log = [];
  /** Account tokens, by the token: { id, account, client, revoked }. */
  const tokens = new Map();
  /** Keys minted on a token, in order: { id, key, world, account, token, idem, revoked }. */
  const minted = [];
  const keel = {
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
    /** A row as keel holds it now (null when deleted or never there). */
    row(world, type, id) {
      const r = W.get(world)?.rows.get(type)?.get(id);
      return r ? structuredClone(r) : null;
    },
    rows(world, type) {
      return [...(W.get(world)?.rows.get(type)?.values() ?? [])].map((r) => structuredClone(r));
    },
    /** A second hand's write, straight into the world: the seq rises. */
    patchDirect(world, type, id, partial) {
      const w = W.get(world);
      const r = w.rows.get(type).get(id);
      Object.assign(r, partial, { change_seq: ++w.seq });
      return structuredClone(r);
    },
    deleteDirect(world, type, id) {
      const w = W.get(world);
      const r = w.rows.get(type).get(id);
      if (!r) return;
      w.rows.get(type).delete(id);
      w.tomb.set(id, ++w.seq);
      // keel's scrub: every row that names it lets it go, each at a fresh seq (a Pin's element_id too).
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
    },
    handle,
  };

  function json(status, body, headers = {}) {
    return { status, headers: { 'content-type': 'application/json', ...cors, 'access-control-expose-headers': 'Retry-After, RateLimit-Reset, Idempotent-Replay', ...headers }, body: body === null ? '' : JSON.stringify(body) };
  }

  /** A type's link fields, from the schema: { field: { kind, target } } (a Pin's generic pair is its own rule). */
  function linkFieldsOf(type) {
    const out = {};
    for (const [f, d] of Object.entries(FIELD_SCHEMA[type] ?? {})) if ((d.type === 'single_link' || d.type === 'multi_link') && d.target !== 'any') out[f] = { kind: d.type, target: d.target };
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
   * A fault { on(req) → bool, then: 'lose' | 'drop' | 'hang' | answer | (req) → answer, delayMs } is
   * used once: 'lose' writes and then fails on the way back (the answer is lost, the write landed);
   * 'drop' fails before anything is written.
   */
  function handle(req) {
    const u = new URL(req.url);
    const m = req.method.toUpperCase();
    const p = u.pathname.replace(/^\/api\/v2/, '');
    const entry = { m, path: p, q: u.search, pin: req.headers['api-pin'] ?? null, key: req.headers['api-key'] ?? null, bearer: (req.headers.authorization ?? '').replace(/^Bearer /, '') || null, ifMatch: req.headers['if-match'] ?? null, idem: req.headers['idempotency-key'] ?? null, body: req.body ?? null, at: Date.now() };
    log.push(entry);
    if (m === 'OPTIONS') return { status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: '' };
    const f = faults.findIndex((x) => x.on(entry));
    let fault = null;
    if (f >= 0) [fault] = faults.splice(f, 1);
    if (fault?.then === 'drop') return { abort: true };
    if (fault?.then === 'hang') return { hang: true };
    if (fault?.then && typeof fault.then === 'object') return fault.then;
    if (fault && typeof fault.then === 'function') {
      const a = fault.then(entry);
      if (a) return a;
    }
    const answer = route(m, p, u, req, entry);
    if (fault?.then === 'lose') return { abort: true, landed: answer };
    // The front's gateway timing out after keel wrote: the write landed, the answer is a 504 page.
    if (fault?.then === 'gateway') return { status: 504, headers: { 'content-type': 'text/html', ...cors }, body: '<html><body>504 Gateway Time-out</body></html>' };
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
      return json(200, { id: w.id, name: w.name, counts: { total: Object.values(types).reduce((a, b) => a + b, 0), types } });
    }
    const type = parts[0];
    if (!TYPES.includes(type)) return json(404, envelope('not_found', 'No such type.'));
    const table = w.rows.get(type);
    const id = parts[1] ?? null;

    if (m === 'GET') {
      if (!k && !w.public && !reader) return json(404, envelope('not_found', 'World not found.'));
      if (id) {
        const r = table.get(id);
        if (r) return json(200, r);
        if (w.tomb.has(id)) return json(410, { ...envelope('gone', 'This element was deleted.'), change_seq: w.tomb.get(id) });
        return json(404, envelope('not_found', 'Not found.'));
      }
      let list = [...table.values()];
      const ids = u.searchParams.get('ids');
      if (ids) list = list.filter((r) => ids.split(',').includes(r.id));
      const mapF = u.searchParams.get('map');
      if (mapF) list = list.filter((r) => r.map === mapF);
      const el = u.searchParams.get('element');
      if (el) list = list.filter((r) => r.element_id === el);
      if (u.searchParams.get('expand') === 'map') list = list.map((r) => ({ ...r, map: r.map ? { id: r.map, name: w.rows.get('map').get(r.map)?.name ?? null } : null }));
      return json(200, { data: list, has_more: false, next_cursor: null });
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
        else if (REFUSED.has(f) || !(f === 'id' || f === 'hidden' || /^(x|atlas|shadow)_/.test(f) || f in FIELD_SCHEMA[type])) return json(422, envelope('invalid_request', REFUSED.has(f) ? `${f} is read-only.` : `Unknown field: ${f}`, { param: f }));
      }
      if (!('name' in body)) return json(422, envelope('invalid_request', 'name is required.', { param: 'name' }));
      const hide = body.hidden ?? false;
      delete body.hidden;
      if (typeof hide !== 'boolean') return json(422, envelope('invalid_request', 'hidden must be true or false.', { param: 'hidden' }));
      if (hide && k.kind !== 'owner' && k.role !== 'co_builder') return json(403, envelope('hidden_not_allowed', 'Only the world’s owner and its co-builders can create an element hidden.'));
      const nid = body.id ?? crypto.randomUUID();
      if ([...W.values()].some((x) => TYPES.some((t) => x.rows.get(t).has(nid)))) return json(409, envelope('id_conflict', 'An element with this id exists.'));
      if (type === 'pin') {
        if (body.map && !w.rows.get('map').has(body.map)) return json(400, envelope('invalid_link', 'No such map.', { param: 'map' }));
        const et = typeof body.element_type === 'string' ? body.element_type : null;
        if (body.element_id && (!et || !w.rows.get(et)?.has(body.element_id))) return json(400, envelope('invalid_link', 'No such element.', { param: 'element_id' }));
      } else {
        const bad = badLink(w, type, body);
        if (bad) return bad;
      }
      const row = { ...body, id: nid, type, change_seq: ++w.seq, created_by: k.membership ?? null, ...(hide ? { hidden: true } : {}) };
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
      Object.assign(r, { [field]: list, change_seq: ++w.seq });
      return json(200, r);
    }
    if (m === 'PATCH') {
      // keel: a patch of an id not live is 404, deleted or never there.
      if (!r) return json(404, envelope('not_found', 'Not found.'));
      if (want !== null && want !== r.change_seq) return json(412, { ...envelope('precondition_failed', 'The element changed since that seq.'), current: r });
      const partial = JSON.parse(req.body ?? '{}');
      const bad = badLink(w, type, partial);
      if (bad) return bad;
      if (k.kind === 'agent' && w.proposals) return json(202, { proposal: { id: crypto.randomUUID(), element: id, fields: partial } });
      const over = overBar(w, type, { ...r, ...partial });
      if (over) return over;
      Object.assign(r, partial, { change_seq: ++w.seq });
      return json(200, r);
    }
    if (m === 'DELETE') {
      // keel: a delete of an id not live is the no-op 204, whatever the tag.
      if (!r) return json(204, null);
      if (want !== null && want !== r.change_seq) return json(412, { ...envelope('precondition_failed', 'The element changed since that seq.'), current: r });
      if (k.kind === 'agent' && w.proposals) return json(403, envelope('proposed_only', 'A seat may not delete here.'));
      table.delete(id);
      w.tomb.set(id, ++w.seq);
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
    const a = keel.handle({ method: init.method ?? 'GET', url, headers, body: typeof init.body === 'string' ? init.body : init.body ?? null });
    if (a.abort) {
      if (a.landed) onLanded?.(a.landed);
      throw new TypeError('Failed to fetch');
    }
    if (a.hang) {
      return new Promise((_, rej) => init.signal?.addEventListener('abort', () => rej(init.signal.reason ?? new DOMException('aborted', 'AbortError'))));
    }
    if (a.delayMs) await new Promise((r) => setTimeout(r, a.delayMs));
    return new Response(a.status === 204 ? null : a.body, { status: a.status, headers: a.headers });
  };
}

/** Route www.onlyworlds.com through the played keel in a Playwright context. */
export async function routeKeel(ctx, keel, { origin = 'https://www.onlyworlds.com', other } = {}) {
  await ctx.route(`${origin}/**`, async (route) => {
    const req = route.request();
    const a = keel.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
    const fallback = other ? await other(route, a) : false;
    if (fallback) return;
    if (a.abort) return route.abort('failed').catch(() => {});
    if (a.hang) return;
    const go = () => route.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
    if (a.delayMs) setTimeout(go, a.delayMs);
    else return go();
  });
}
