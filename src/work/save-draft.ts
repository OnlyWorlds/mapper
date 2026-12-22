// A draft map saved to its world, and a half-done save given up. `saveDraft` is one road, pressed as often
// as it takes: first the picture (a ticket, then the upload under the Map's own id), then the rows in
// atomic batches that never write over anything (core/draft-save.ts), then the map's rows read again, since
// a batch's answer carries no `change_seq` and the board edits only a row that has one.
//
// What makes a second press safe is never a guess at what the first one did:
//   - every id was made with the thing, so both presses name the same rows and the same picture;
//   - a picture already up answers 409 `exists` with its address, and that address is taken;
//   - a batch already in answers `id_conflict` for its rows; those are read by id, the ones this world
//     holds are saved, and only the rest is sent again, as a batch without them;
//   - before anything is sent, the draft on the computer says so (`save`), each row as it was first sent.
//     A row changed on the draft since is patched, one taken off it since is deleted, both on the seq just
//     read; a row left alone is never touched, whoever changed it meanwhile.
//
// While a save runs the draft is the runner's: the page takes no act on it, and goes on from the draft in
// the result. The client is the one for the draft's world.
import { OwApiError } from '@onlyworlds/sdk';
import { pinWallWords } from '../core/board';
import type { Draft, DraftSave } from '../core/draft';
import { batchesOf, changedSince, outOrder, pictureKey, readBatch, saveItems, saveNeeds, sentForm, takenOff, type SaveItem } from '../core/draft-save';
import { httpsUrl, linkId, str } from '../core/rows';
import { seqOf } from '../core/store';
import type { Row } from '../core/types';
import type { DraftStore } from '../net/drafts';
import { KeyEnded, LostAnswer, MintFailed, type WriteClient } from '../net/write';
import { isGateway } from './board';

export interface SaveStep {
  at: 'picture' | 'rows' | 'reading' | 'taking out';
  done: number;
  of: number;
}

export interface SaveOptions {
  client: WriteClient;
  store: Pick<DraftStore, 'put' | 'delete'>;
  onStep?: (s: SaveStep) => void;
  /** The most rows a batch takes (the server's cap when not said). */
  batchRows?: number;
  /** How a short wait is slept (the server asks for 2 s between an upload and its removal). */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Why a save stopped:
 *   - `needs`: a world, or a type for a sketch, is still to be chosen;
 *   - `pin`: the world asks for a PIN (`wrong`: the one held was refused). Set it on the client, press again;
 *   - `key`: no key to write on, or it may not write here;
 *   - `lost`: no answer came. What was sent may have landed: press again;
 *   - `wait`: the server asks to wait (a day's pictures, too many wrong PINs, a removal just asked for);
 *   - `room`: the account has no room for the picture;
 *   - `row`: one row was refused for what it says (`row` names it): change it, then press again;
 *   - `elsewhere`: the draft was changed in another tab, or another world or another person holds part of it;
 *   - `refused`: anything else the server would not take.
 */
export type StopWhy = 'needs' | 'pin' | 'key' | 'lost' | 'wait' | 'room' | 'row' | 'elsewhere' | 'refused';

export interface Stopped {
  ok: false;
  /** The draft as it stands now: the page goes on from this one. */
  draft: Draft;
  why: StopWhy;
  words: string;
  wrong?: boolean;
  row?: { id: string; type: string };
  error?: unknown;
  /** The computer did not keep the draft as it stands, said in words. */
  notKept: string | null;
}

export interface Saved {
  ok: true;
  /** The Map's id: a map in a world like any other from here on. */
  map: string;
  /** The map's rows as the world holds them now, by type, each with its `change_seq`. */
  rows: Map<string, Row[]>;
  /** The draft could not be taken off the computer, said in words (saving it again changes nothing). */
  notKept: string | null;
}

export const LOST_SAVE_LINE = 'The save was cut off before OnlyWorlds answered. Press Save again: nothing is saved twice.';
export const LOST_GIVE_UP_LINE = 'OnlyWorlds did not answer. Press it again to finish taking out what was saved.';

/** Thrown inside a run, to stop it with its words. */
class Stop extends Error {
  constructor(
    readonly why: StopWhy,
    readonly words: string,
    readonly more: { wrong?: boolean; row?: { id: string; type: string }; error?: unknown } = {},
  ) {
    super(words);
  }
}

const isApi = (e: unknown, status: number, code?: string): e is OwApiError => e instanceof OwApiError && e.status === status && (code === undefined || e.code === code);

/** What a failed call says. */
function stopOf(e: unknown, client: WriteClient, lost: string): Stop {
  if (e instanceof Stop) return e;
  const error = e;
  if (e instanceof LostAnswer || isGateway(e)) return new Stop('lost', lost, { error });
  if (e instanceof KeyEnded) return new Stop('key', 'Your sign-in ended. Sign in again, then press Save.', { error });
  if (e instanceof MintFailed) {
    if (e.why === 'pin-required') return new Stop('key', 'Set a PIN on your OnlyWorlds account to save maps in worlds you help build, then sign in again.', { error });
    if (e.why === 'ended' || e.why === 'closed') return new Stop('key', 'Your sign-in ended. Sign in again, then press Save.', { error });
    return new Stop('key', 'OnlyWorlds did not make a key for saving in this world. Press Save again.', { error });
  }
  if (e instanceof OwApiError) {
    if (e.param === 'API-Pin' && e.status === 401) return new Stop('pin', client.hasPin ? 'That PIN is not right. Type it again.' : 'This world asks for a PIN before it saves.', { wrong: client.hasPin, error });
    if (e.param === 'API-Pin' && e.status === 429) return new Stop('wait', pinWallWords(e.retryAfter, false), { error });
    if (e.code === 'quota_exceeded') return new Stop('wait', 'This world has taken all the pictures it takes in a day. Try again tomorrow.', { error });
    if (e.code === 'storage_full' || (e.status === 413 && e.code === 'too_large')) return new Stop('room', 'The account has no room left for this picture.', { error });
    // The media host's own refusal of a ticket (used, or too old): the next press asks for another.
    if (e.code?.startsWith('ticket_')) return new Stop('lost', lost, { error });
    if (e.status === 401) {
      // A key the sign-in made and the server no longer takes: the next press makes another.
      client.keyRefused();
      return new Stop('key', client.minted ? 'OnlyWorlds no longer takes the key made for this world. Press Save again to make a new one.' : 'OnlyWorlds did not accept this key.', { error });
    }
    if (e.status === 403) return new Stop('key', 'You may not save in this world.', { error });
    if (e.status === 429) return new Stop('wait', 'OnlyWorlds asks to wait a minute. Then press Save again.', { error });
    if (e.status >= 500) return new Stop('lost', lost, { error });
    return new Stop('refused', `OnlyWorlds did not take the map: ${e.message}`, { error });
  }
  console.error(e);
  return new Stop('refused', 'Something went wrong on this page, and the save stopped. Press Save again.', { error });
}

/** The run's own hold on the draft: each change of its save is written down before the call it is about. */
class Run {
  notKept: string | null = null;
  constructor(
    public draft: Draft,
    private readonly store: SaveOptions['store'],
  ) {}

  get save(): DraftSave {
    return this.draft.save!;
  }

  async keep(save: DraftSave | null): Promise<void> {
    this.draft = { ...this.draft, save };
    const k = await this.store.put(this.draft);
    if (k.ok) this.notKept = null;
    else if (k.why === 'elsewhere') throw new Stop('elsewhere', k.words);
    // Full or refused: the map is still held here, and saving it is the way out. Said in the result.
    else this.notKept = k.words;
  }
}

export async function saveDraft(draft: Draft, picture: Blob, o: SaveOptions): Promise<Saved | Stopped> {
  const run = new Run(draft, o.store);
  try {
    const needs = saveNeeds(draft);
    if (needs.world) throw new Stop('needs', 'Choose a world to save this map in.');
    if (needs.types) throw new Stop('needs', 'Choose what each new element is, then press Save.');
    if (draft.save && draft.save.world !== draft.world!.id) throw new Stop('elsewhere', 'Part of this map is saved in another world already. Save it there, or take it out of there first.');
    if (!draft.save) await run.keep({ world: draft.world!.id, picture: { sent: false, url: null }, sent: {} });

    const url = run.save.picture.url ?? (await sendPicture(run, picture, o));
    const items = saveItems(await named(run.draft, o.client), url);
    await sendRows(run, items, o);
    o.onStep?.({ at: 'reading', done: 0, of: 1 });
    const rows = await settle(run, items, o.client);
    o.onStep?.({ at: 'reading', done: 1, of: 1 });
    const gone = await o.store.delete(draft.id);
    return { ok: true, map: draft.id, rows, notKept: gone.ok ? null : gone.words };
  } catch (e) {
    const s = stopOf(e, o.client, LOST_SAVE_LINE);
    return { ok: false, draft: run.draft, why: s.why, words: s.words, ...s.more, notKept: run.notKept };
  }
}

/** The picture up on the media host, once: its address. */
async function sendPicture(run: Run, picture: Blob, o: SaveOptions): Promise<string> {
  const { world } = run.save;
  o.onStep?.({ at: 'picture', done: 0, of: 1 });
  // Read whole before anything is asked for: a picture this computer can no longer read spends no ticket.
  const bytes = await picture.arrayBuffer().catch((error) => {
    throw new Stop('refused', 'The picture could not be read on this computer. Nothing was sent.', { error });
  });
  const ticket = await o.client.ticket();
  // The ticket names the key's own world: a key for another one stops here, before anything is written.
  if (ticket.prefix !== `u/${world}/`) throw new Stop('refused', 'This key is for another world. Nothing was saved.');
  const key = pictureKey(world, run.draft.id, picture.type);
  if (!run.save.picture.sent) await run.keep({ ...run.save, picture: { sent: true, url: null } });
  let url: string | null;
  try {
    url = httpsUrl((await o.client.upload(bytes, key, ticket)).url);
  } catch (e) {
    // Sent before, and it landed: the name is this Map's alone, so it is this picture.
    if (!isApi(e, 409, 'exists')) throw e;
    url = httpsUrl((e.detail as { url?: unknown } | null)?.url);
  }
  if (!url) throw new Stop('refused', 'OnlyWorlds took the picture and did not say where it is. Press Save again.');
  await run.keep({ ...run.save, picture: { sent: true, url } });
  o.onStep?.({ at: 'picture', done: 1, of: 1 });
  return url;
}

/** The names of placed elements not known here (a private world's, after a reload), read for their Pins. Never kept. */
async function named(d: Draft, client: WriteClient): Promise<Draft> {
  const want = new Map<string, string[]>();
  for (const p of d.pins) {
    if (p.element.name !== null) continue;
    want.set(p.element.type, [...(want.get(p.element.type) ?? []), p.element.id]);
  }
  if (!want.size) return d;
  const names = new Map<string, string>();
  for (const [type, ids] of want) for (const r of await client.byIds(type, [...new Set(ids)])) names.set(r.id, str(r, 'name') ?? '');
  return { ...d, pins: d.pins.map((p) => (p.element.name === null ? { ...p, element: { ...p.element, name: names.get(p.element.id) ?? null } } : p)) };
}

async function sendRows(run: Run, items: readonly SaveItem[], o: SaveOptions): Promise<void> {
  let done = 0;
  o.onStep?.({ at: 'rows', done, of: items.length });
  for (const batch of batchesOf(items, o.batchRows)) {
    let left = batch;
    // Each turn either ends the batch, stops the save, or leaves fewer rows: it cannot go round for ever.
    while (left.length) {
      const fresh = left.filter((i) => !run.save.sent[i.element.id]);
      if (fresh.length) await run.keep({ ...run.save, sent: { ...run.save.sent, ...Object.fromEntries(fresh.map((i) => [i.element.id, sentForm(i, run.draft)])) } });
      const got = readBatch(left, await o.client.createAll(left));
      if (got.is === 'written') break;
      if (got.is === 'refused') throw refusal(got.item, got.error?.message, run.draft);
      const here = await present(o.client, got.held.map((i) => ({ id: i.element.id, type: i.type })));
      if (got.held.some((i) => !here.has(i.element.id))) throw new Stop('elsewhere', 'Part of this map is held in another world already, so it cannot be saved in this one.');
      left = left.filter((i) => !here.has(i.element.id));
    }
    done += batch.length;
    o.onStep?.({ at: 'rows', done, of: items.length });
  }
}

function refusal(item: SaveItem | null, message: string | undefined, d: Draft): Stop {
  if (!item) return new Stop('refused', 'OnlyWorlds did not take the map, and did not say why. Nothing of this step was saved.');
  const name = String(item.element.name ?? '').trim();
  const what = item.element.id === d.id ? 'the map itself' : `${item.type === 'marker' ? 'a point of an outline' : `the ${item.type}`}${name ? ` “${name}”` : ''}`;
  return new Stop('row', `OnlyWorlds did not take ${what}: ${message ?? 'no reason given'}`, { row: { id: item.element.id, type: item.type } });
}

/** Which of these rows the world holds, each as it is now. */
async function present(client: WriteClient, rows: readonly { id: string; type: string }[]): Promise<Map<string, Row>> {
  const byType = new Map<string, string[]>();
  for (const r of rows) byType.set(r.type, [...(byType.get(r.type) ?? []), r.id]);
  const out = new Map<string, Row>();
  for (const [type, ids] of byType) for (const r of await client.byIds(type, ids)) out.set(r.id, r);
  return out;
}

/** The map read again, and what the draft changed since a row was first sent put right on the seq just read. */
async function settle(run: Run, items: readonly SaveItem[], client: WriteClient): Promise<Map<string, Row[]>> {
  const { id } = run.draft;
  const { sent } = run.save;
  const off = takenOff(sent, items);
  const all = [...items.map((i) => ({ id: i.element.id, type: i.type })), ...off];
  const held = await present(client, all.filter((r) => r.type !== 'pin' && r.type !== 'marker'));
  if (!held.has(id)) throw new Stop('elsewhere', 'The map was saved, and someone took it out of the world since. Press Save to put it back.');
  for (const type of ['pin', 'marker']) for (const r of await client.list(type, { map: id })) held.set(r.id, { ...r, type });

  for (const i of items) {
    const row = held.get(i.element.id);
    const was = sent[i.element.id];
    const seq = seqOf(row);
    if (!row || !was || seq === null) continue;
    const patch = changedSince(was.body, i.element, row);
    if (!Object.keys(patch).length) continue;
    const next = await theirs(client.patch(i.type, row.id, patch, seq));
    if (next) held.set(row.id, next);
  }
  for (const r of off) {
    const seq = seqOf(held.get(r.id));
    if (seq === null) continue;
    await theirs(client.delete(r.type, r.id, seq));
    held.delete(r.id);
  }

  const type = new Map(all.map((r) => [r.id, r.type]));
  const rows = new Map<string, Row[]>();
  for (const r of held.values()) {
    const t = type.get(r.id) ?? str(r, 'type') ?? '';
    rows.set(t, [...(rows.get(t) ?? []), r]);
  }
  return rows;
}

/** A write on a seq just read, met by someone else's in the moment between: theirs stays. */
async function theirs<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (isApi(e, 412) || isApi(e, 404) || isApi(e, 410)) return null;
    throw e;
  }
}

export type GaveUp = { ok: true; draft: Draft; notKept: string | null } | Stopped;

/**
 * A save given up for good: every row it put in the world is taken out (only rows this save sent, the
 * Map last), then the picture. The draft stays on the computer, as one never saved. Cut short, it is pressed
 * again and goes on. Refused when someone has since put something of theirs on the map.
 */
export async function giveUpSave(draft: Draft, o: SaveOptions): Promise<GaveUp> {
  const run = new Run(draft, o.store);
  const { client } = o;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  try {
    if (!draft.save) return { ok: true, draft, notKept: null };
    const { sent, world } = draft.save;
    const ids = Object.entries(sent).map(([id, s]) => ({ id, type: s.type }));
    if (ids.length) {
      for (const type of ['pin', 'marker']) {
        const others = (await client.list(type, { map: draft.id })).filter((r) => !sent[r.id] && linkId(r.map) === draft.id);
        if (others.length) throw new Stop('elsewhere', 'Someone has added to this map in the world, so it stays there. Save the rest of it, or take it out in the world.');
      }
      const here = await present(client, ids);
      const out = outOrder(ids.filter((r) => here.has(r.id)));
      let done = 0;
      for (const r of out) {
        o.onStep?.({ at: 'taking out', done: done++, of: out.length });
        const seq = seqOf(here.get(r.id));
        if (seq === null) throw new Stop('refused', 'OnlyWorlds did not say how this map stands now. Press it again.');
        await client.delete(r.type, r.id, seq).catch((e) => {
          throw isApi(e, 412) ? new Stop('elsewhere', 'Someone changed this map in the world just now. Press it again to take it out.', { error: e }) : e;
        });
      }
    }
    if (draft.save.picture.sent) await removePicture(client, pictureKey(world, draft.id, draft.picture.type), sleep);
    await run.keep(null);
    return { ok: true, draft: run.draft, notKept: run.notKept };
  } catch (e) {
    const s = stopOf(e, client, LOST_GIVE_UP_LINE);
    return { ok: false, draft: run.draft, why: s.why, words: s.words, ...s.more, notKept: run.notKept };
  }
}

async function removePicture(client: WriteClient, key: string, sleep: (ms: number) => Promise<void>): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      return await client.removePicture(key);
    } catch (e) {
      // None there: it never landed, or it is out already.
      if (isApi(e, 404)) return;
      if (!isApi(e, 409)) throw e;
      // Just uploaded and not yet recorded: a moment settles it. A picture that never landed, or a removal
      // already asked for, is held for up to ten minutes.
      if (e.code === 'upload_pending' && i < 2) {
        await sleep((e.retryAfter ?? 2) * 1000);
        continue;
      }
      throw new Stop('wait', 'The map is out of the world. OnlyWorlds is still settling its picture: press it again in ten minutes.', { error: e });
    }
  }
}
