// A draft map saved to its world, and a half-done save given up. `saveDraft` is one road, pressed as often
// as it takes: whose key it is, then the picture (a ticket, then the upload under the Map's own id), then
// the rows in atomic batches that never write over anything (core/draft-save.ts), then every row read back
// and held against what was drawn. Only when nothing is missing and nothing differs does the draft leave
// the computer.
//
// What makes a second press safe is never a guess at what the first one did:
//   - every id was made with the thing, so both presses name the same rows and the same picture;
//   - a picture already up answers 409 `exists` with its address, and that address is taken;
//   - a batch already in answers `id_conflict` for its rows; those are read by id, the ones this world
//     holds are saved, and only the rest is sent again, as a batch without them;
//   - before anything is sent, the draft on the computer says so (`save`), each value of each row. In the
//     world a value this draft sent is its own: where the draft has changed since, it is patched, on the seq
//     just read. A link a delete has emptied is set again. Any other value is somebody else's: it stays, and
//     where it is not what was drawn the save stops and says so, once; pressed again, it is left as it is.
//   - both roads write the draft to the computer before their first call, so a tab that is behind another is
//     stopped with the world untouched.
//
// Nothing somebody else has written is ever removed, and a new element stays in the world once it is there:
// giving up takes out the Map and the Pins, points and Zones this draft put on it, or, when anybody has
// touched any of them, nothing at all.
//
// Not guarded: a delete, a change or a picture's removal that got no answer, and that the server carries out
// only after the next save has read the map back, still does its one thing. A save's batch waits behind the
// writes already queued for the world, so for a row that is hardly possible; a picture's removal has no queue.
//
// While a save runs the draft is the runner's: the page takes no act on it, and goes on from the draft in
// the result.
import { OwApiError } from '@onlyworlds/sdk';
import { pinWallWords } from '../core/board';
import type { Draft, DraftSave, LostBatch, SentRow } from '../core/draft';
import { batchesOf, emptied, isMapRow, outOrder, pictureKey, readBatch, readRow, saveItems, saveNeeds, sending, sentForm, staysWords, takenOff, touched, written, type BatchSlot, type Hand, type SaveItem } from '../core/draft-save';
import { inRange } from '../core/dates';
import { httpsUrl, str } from '../core/rows';
import { dateTooFarWords } from '../core/time-words';
import { nounOf } from '../core/zone-words';
import { seqOf } from '../core/store';
import type { Row } from '../core/types';
import { STORE_WORDS, type DraftStore } from '../net/drafts';
import { KeyEnded, LostAnswer, MintFailed, type WriteClient } from '../net/write';
import { isGateway } from './board';

export interface SaveStep {
  at: 'picture' | 'rows' | 'reading' | 'putting right' | 'taking out';
  done: number;
  of: number;
}

export interface SaveOptions {
  client: WriteClient;
  store: Pick<DraftStore, 'put' | 'delete'>;
  onStep?: (s: SaveStep) => void;
  /** The person was told that this computer keeps no note of the save (`unkept`), and goes on. */
  unkept?: boolean;
  /** The most rows a batch takes (the server's cap when not said). */
  batchRows?: number;
  /** How a short wait is slept (the server asks for 2 s between an upload and its removal). */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Why a save, or a give up, stopped:
 *   - `needs`: a world, or a type for a sketch, is still to be chosen;
 *   - `unkept`: this computer cannot keep a note of what is sent. Ask, then call again with `unkept: true`;
 *   - `pin`: the world asks for a PIN (`wrong`: the one held was refused). Set it on the client, press again;
 *   - `key`: no key to write on, one for another world, or it may not write here;
 *   - `lost`: no answer came. What was sent may have landed: press again;
 *   - `wait`: the server asks to wait (a day's pictures, too many wrong PINs, a removal just asked for), or
 *     a batch with no answer may still be written;
 *   - `room`: the account has no room for the picture;
 *   - `row`: one row was refused for what it says (`row` names it, and the field): change it, then press again;
 *   - `missing`: rows once sent are not in the world (`rows`): press again to put them back;
 *   - `changed`: somebody has these rows otherwise than drawn (`rows`): press again to leave them so, or
 *     change them on the draft first;
 *   - `elsewhere`: the draft was changed in another tab, another world holds part of it, or (giving up)
 *     somebody else has touched the map, or it is there and this computer has no note of it: `rows` names what;
 *   - `done`: the map is saved already;
 *   - `refused`: anything else the server would not take.
 */
export type StopWhy = 'needs' | 'unkept' | 'pin' | 'key' | 'lost' | 'wait' | 'room' | 'row' | 'missing' | 'changed' | 'elsewhere' | 'done' | 'refused';

export interface RowName {
  id: string;
  type: string;
}

interface StopMore {
  wrong?: boolean;
  /** `field`: the one refused, where the server names it (a Map's `location` or `parent_map`: see setLocation, setParent). */
  row?: RowName & { field?: string };
  rows?: RowName[];
  error?: unknown;
}

export interface Stopped extends StopMore {
  ok: false;
  /** The draft as it stands now: the page goes on from this one. */
  draft: Draft;
  why: StopWhy;
  words: string;
  /** The computer did not keep the draft as it stands, said in words. */
  notKept: string | null;
}

/** A row that stays in the world though the draft lets it go. */
export interface Stays extends RowName {
  name: string;
  /** A Zone's: it is a region or a line to the person. */
  shape?: unknown;
}

export interface Saved {
  ok: true;
  /** The Map's id: a map in a world like any other from here on. */
  map: string;
  /** The map's rows as the world holds them now, by type, each with its `change_seq`. Empty when it was saved before. */
  rows: Map<string, Row[]>;
  /** Rows left as somebody else has them in the world. */
  theirs: RowName[];
  /** Rows taken off the draft after they were sent, and still in the world: a new element, or a row somebody has touched. */
  stays: Stays[];
  /** To be said beside "saved": what stays. Null: nothing. */
  words: string | null;
  /** The draft could not be taken off the computer, said in words. */
  notKept: string | null;
}

export type GaveUp = { ok: true; draft: Draft; stays: Stays[]; words: string | null; notKept: string | null } | Stopped;

export const LOST_SAVE_LINE = 'The save was cut off before OnlyWorlds answered. Press Save again: nothing is saved twice.';
export const LOST_GIVE_UP_LINE = 'OnlyWorlds did not answer. Press Give up again to finish taking out what was saved.';
/** Given up with only the picture ever sent, and perhaps refused: nothing had come into the world to be taken out. */
export const NOTHING_THERE_LINE = 'The map is not in the world. OnlyWorlds is still settling whether its picture is. Press Give up again in ten minutes.';
export const UNREAD_LINE = 'The answer that came was not from OnlyWorlds. If this network asks you to sign in, do that first, then press again.';
export const UNKEPT_LINE = 'This browser cannot keep a note of what is sent to your world. Go on anyway, and leave this page open until it is finished?';
export const UNKEPT_GIVE_UP_LINE = 'This browser cannot keep a note of what is taken out of your world. Go on anyway, and leave this page open until it is finished?';
export const OTHER_WORLD_LINE = 'This key is for another world. Nothing was changed. Use the key of the world this map belongs to.';
export const SAVED_KEPT_LINE = 'The map is saved. Its copy in this browser could not be deleted: delete it from your list.';
export const SAVED_ELSEWHERE_LINE = 'The map is saved as it was here, and it was changed in another tab meanwhile. Open it again and press Save there for the rest.';

/** How long a batch with no answer may still be written: the server can hold one for minutes behind another write. */
export const LANDS_WITHIN_MS = 10 * 60_000;
/** How often the map is read and put right in one press before the save stops. */
const TURNS = 4;

/** Thrown inside a run, to stop it with its words. */
class Stop extends Error {
  constructor(
    readonly why: StopWhy,
    readonly words: string,
    readonly more: StopMore = {},
  ) {
    super(words);
  }
}

const isApi = (e: unknown, status: number, code?: string): e is OwApiError => e instanceof OwApiError && e.status === status && (code === undefined || e.code === code);

/** What each road says of a call that failed: its own verb, and the press it means. */
interface Road {
  lost: string;
  unkept: string;
  ended: string;
  pin: string;
  noPin: string;
  noKey: string;
  keyGone: string;
  mayNot: string;
  day: string;
  room: string;
  wait: string;
  not: string;
  broke: string;
  /** The draft is not kept on the computer. */
  full: string;
  refused: string;
}

/** The page's own key, no longer taken: the same press makes another. For Save, and for Give up. */
export const KEY_GONE_LINES = ['Save', 'Give up'].map((press) => `OnlyWorlds no longer takes the key made for this world. Press ${press} again to make a new one.`);

const SAVING: Road = {
  lost: LOST_SAVE_LINE,
  unkept: UNKEPT_LINE,
  ended: 'Your sign-in ended. Sign in again, then press Save.',
  pin: 'This world asks for a PIN before it saves.',
  noPin: 'Set a PIN on your OnlyWorlds account to save maps in worlds you help build, then sign in again.',
  noKey: 'OnlyWorlds did not make a key for saving in this world. Press Save again.',
  keyGone: KEY_GONE_LINES[0],
  mayNot: 'You may not save in this world.',
  day: 'This world has taken all the pictures it takes in a day. Try again tomorrow.',
  room: 'The account has no room left for this picture.',
  wait: 'OnlyWorlds asks to wait a minute. Then press Save again.',
  not: 'OnlyWorlds did not take the map',
  broke: 'Something went wrong on this page, and the save stopped. Press Save again.',
  full: STORE_WORDS.full,
  refused: STORE_WORDS.refused,
};

const GIVING_UP: Road = {
  lost: LOST_GIVE_UP_LINE,
  unkept: UNKEPT_GIVE_UP_LINE,
  ended: 'Your sign-in ended. Sign in again, then press Give up again.',
  pin: 'This world asks for a PIN before anything is taken out.',
  noPin: 'Set a PIN on your OnlyWorlds account to take a map out of a world you help build, then sign in again.',
  noKey: 'OnlyWorlds did not make a key for this world. Press Give up again.',
  keyGone: KEY_GONE_LINES[1],
  mayNot: 'You may not take anything out of this world.',
  day: 'OnlyWorlds asks to wait. Press Give up again tomorrow.',
  room: 'OnlyWorlds refused to take the map out: the account has no room left.',
  wait: 'OnlyWorlds asks to wait a minute. Then press Give up again.',
  not: 'OnlyWorlds refused to take the map out',
  broke: 'Something went wrong on this page before the map was all taken out. Press Give up again.',
  full: 'This browser has no room left for the map. The last change is not kept: free some space.',
  refused: 'This browser did not let the mapper keep the map. It is lost when you leave this page.',
};

/** What a failed call says. */
function stopOf(e: unknown, client: WriteClient, road: Road): Stop {
  if (e instanceof Stop) return e;
  const error = e;
  if (e instanceof LostAnswer || isGateway(e)) return new Stop('lost', road.lost, { error });
  if (e instanceof SyntaxError) return new Stop('lost', UNREAD_LINE, { error });
  if (e instanceof KeyEnded) return new Stop('key', road.ended, { error });
  if (e instanceof MintFailed) {
    if (e.why === 'pin-required') return new Stop('key', road.noPin, { error });
    if (e.why === 'ended' || e.why === 'closed') return new Stop('key', road.ended, { error });
    return new Stop('key', road.noKey, { error });
  }
  if (e instanceof OwApiError) {
    if (e.param === 'API-Pin' && e.status === 401) return new Stop('pin', client.hasPin ? 'That PIN is not right. Type it again.' : road.pin, { wrong: client.hasPin, error });
    if (e.param === 'API-Pin' && e.status === 429) return new Stop('wait', pinWallWords(e.retryAfter, false), { error });
    if (e.code === 'quota_exceeded') return new Stop('wait', road.day, { error });
    if (e.code === 'storage_full' || (e.status === 413 && e.code === 'too_large')) return new Stop('room', road.room, { error });
    // The media host's own refusal of a ticket (used, or too old): the next press asks for another.
    if (e.code?.startsWith('ticket_')) return new Stop('lost', road.lost, { error });
    if (e.status === 401) {
      // A key the sign-in made and the server no longer takes: the next press makes another.
      client.keyRefused();
      return new Stop('key', client.minted ? road.keyGone : 'OnlyWorlds did not accept this key.', { error });
    }
    if (e.code === 'not_author') return new Stop('key', 'Part of this map was put there by another member, and only they or the world’s builders may change it. Sign in as before, then press again.', { error });
    if (e.status === 403) return new Stop('key', road.mayNot, { error });
    if (e.status === 429) return new Stop('wait', road.wait, { error });
    if (e.status >= 500) return new Stop('lost', road.lost, { error });
    return new Stop('refused', `${road.not}: ${e.message}`, { error });
  }
  console.error(e);
  return new Stop('refused', road.broke, { error });
}

/** The run's own hold on the draft: what is about to be sent is written down before it goes. */
class Run {
  notKept: string | null = null;
  /** Something learned since the last write to the computer. */
  private unsaid = false;
  /** The record of the rows as this computer last kept it. */
  private noted: DraftSave['sent'];
  constructor(
    public draft: Draft,
    private readonly o: SaveOptions,
    private readonly road: Road,
  ) {
    this.noted = draft.save?.sent ?? {};
  }

  get save(): DraftSave {
    return this.draft.save ?? { world: this.draft.world!.id, picture: { sent: false, url: null }, sent: {} };
  }

  /** What an answer said, kept with the next write. */
  note(save: DraftSave): void {
    this.draft = { ...this.draft, save };
    this.unsaid = true;
  }

  /**
   * Written down before a call: without it the call is not made, unless the person said to go on. Then as much
   * is kept as there is room for: that something is on its way, if not each row of it.
   */
  async keep(save: DraftSave | null = this.draft.save): Promise<void> {
    await this.put({ ...this.draft, save });
    if (!this.notKept) return;
    if (!this.o.unkept) throw new Stop('unkept', this.road.unkept);
    const k = save && (await this.o.store.put({ ...this.draft, save: { ...save, sent: this.noted } }));
    if (k && !k.ok && k.why === 'elsewhere') throw new Stop('elsewhere', k.words);
  }

  /** Written down when all is done: nothing hangs on it any more. */
  async put(draft: Draft): Promise<void> {
    this.draft = draft;
    const k = await this.o.store.put(draft);
    if (!k.ok && k.why === 'elsewhere') throw new Stop('elsewhere', k.words);
    this.notKept = k.ok ? null : k.why === 'elsewhere' ? k.words : this.road[k.why];
    this.unsaid = false;
    if (k.ok) this.noted = draft.save?.sent ?? {};
  }

  /** The run stops: what was learned is written down if it can be. */
  async stopped(e: unknown): Promise<Stopped> {
    let s = stopOf(e, this.o.client, this.road);
    if (this.unsaid) await this.put(this.draft).catch((x) => (s = stopOf(x, this.o.client, this.road)));
    return { ok: false, draft: this.draft, why: s.why, words: s.words, ...s.more, notKept: this.notKept };
  }

  sentRow(id: string, row: SentRow): void {
    this.note({ ...this.save, sent: { ...this.save.sent, [id]: row } });
  }
}

/** The key is for this world: asked at the start of every press, before anything is sent. Answers whose key it is. */
async function inWorld(client: WriteClient, world: string): Promise<Hand> {
  const me = await client.me();
  if (typeof me?.world?.id !== 'string') throw new SyntaxError('the answer names no world');
  if (me.world.id !== world) throw new Stop('key', OTHER_WORLD_LINE);
  return { by: me.membership };
}

export async function saveDraft(draft: Draft, picture: Blob, o: SaveOptions): Promise<Saved | Stopped> {
  const run = new Run(draft, o, SAVING);
  try {
    let end: Pick<Saved, 'rows' | 'theirs' | 'stays'> = { rows: new Map(), theirs: [], stays: [] };
    if (!draft.save?.done) {
      const needs = saveNeeds(draft);
      if (needs.world) throw new Stop('needs', 'Choose a world to save this map in.');
      if (needs.types) throw new Stop('needs', 'Choose what each new element is, then press Save.');
      const far = tooFar(draft);
      if (far) throw far;
      const world = draft.world!.id;
      if (draft.save && draft.save.world !== world) throw new Stop('elsewhere', 'Part of this map is saved in another world already. Save it there, or take it out of there first.');
      await run.keep();
      const hand = await inWorld(o.client, world);

      const url = run.save.picture.url ?? (await sendPicture(run, picture, o));
      const items = saveItems(await named(run.draft, o.client), url);
      await sendRows(run, items, o);
      end = await settle(run, items, o, hand);
    }
    const gone = await o.store.delete(draft.id, true);
    if (!gone.ok && gone.why === 'elsewhere') throw new Stop('elsewhere', SAVED_ELSEWHERE_LINE);
    // Still here: marked as done, so that no later press touches a map that is the world's now.
    if (!gone.ok) await run.put({ ...run.draft, save: { ...run.save, done: true } });
    const world = run.draft.world?.name ?? null;
    return { ok: true, map: draft.id, ...end, words: keptWords(end.stays, world), notKept: gone.ok ? null : SAVED_KEPT_LINE };
  } catch (e) {
    return run.stopped(e);
  }
}

/** What stays though it was taken off: new elements by name, then the rows of the map somebody has touched. */
function keptWords(stays: readonly Stays[], world: string | null): string | null {
  const elements = staysWords(stays.filter((s) => !isMapRow(s.type)).map((s) => s.name), world);
  const onMap = stays.filter((s) => isMapRow(s.type));
  const rest = onMap.length ? `${wasChanged(onMap.map(called), world)}, so ${onMap.length > 1 ? 'they stay' : 'it stays'} on the map.` : null;
  return [elements, rest].filter(Boolean).join(' ') || null;
}

/** The picture up on the media host, once: its address. */
async function sendPicture(run: Run, picture: Blob, o: SaveOptions): Promise<string> {
  const { world } = run.save;
  o.onStep?.({ at: 'picture', done: 0, of: 1 });
  // Read whole before anything is asked for: a picture this computer can no longer read spends no ticket.
  const bytes = await picture.arrayBuffer().catch((error) => {
    throw new Stop('refused', 'The picture could not be read in this browser. Nothing was sent.', { error });
  });
  const ticket = await o.client.ticket();
  if (ticket.prefix !== `u/${world}/`) throw new Stop('key', OTHER_WORLD_LINE);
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
  const own = new Set(items.map((i) => i.element.id));
  let done = 0;
  o.onStep?.({ at: 'rows', done, of: items.length });
  for (const batch of batchesOf(items, o.batchRows)) {
    let left = batch;
    // Each turn either ends the batch, stops the save, or leaves fewer rows: it cannot go round for ever.
    while (left.length) {
      const before = run.save.sent;
      const sent = { ...before };
      for (const i of left) {
        const was = before[i.element.id] ?? leftBefore(run.draft, i);
        // Sent before and sent again: if it goes in now, its row was gone. Taken back below where the row is there.
        sent[i.element.id] = was ? { ...sending(i, run.draft, was), again: true } : sending(i, run.draft);
      }
      // Written with no Map there: a batch that holds the Map itself, or nothing that lies on one.
      const alone = left.some((i) => i.type === 'map') || !left.some((i) => i.type === 'pin' || i.type === 'marker');
      const mine: LostBatch = { at: Date.now(), row: left[0].element.id };
      await run.keep({ ...run.save, sent, ...(alone ? { lost: [...(run.save.lost ?? []), mine] } : {}) });
      const answered = (rest: (l: LostBatch) => LostBatch = (l) => l) => run.note({ ...run.save, lost: run.save.lost?.filter((l) => l !== mine).map(rest) });
      /** Nothing of this batch was written: what was known of its rows before it is what is known now. */
      const nothing = () => (answered(), run.note({ ...run.save, sent: before }));
      const got = readBatch(
        left,
        await o.client.createAll(left).catch((e) => {
          // Refused, or never sent: nothing of it is on its way.
          if ((e instanceof OwApiError && e.status < 500) || e instanceof KeyEnded || e instanceof MintFailed) nothing();
          throw e;
        }),
      );
      if (got.is === 'unread') throw new SyntaxError('the answer is no batch’s');
      if (got.is === 'written') {
        answered((l) => ({ ...l, passed: true }));
        run.note({ ...run.save, sent: { ...run.save.sent, ...Object.fromEntries(left.map((i) => [i.element.id, { ...sentForm(i, run.draft), ...(sent[i.element.id].again ? { again: true } : {}) }])) } });
        break;
      }
      answered();
      if (got.is === 'refused') nothing();
      if (got.is === 'refused') throw refusal(got.item, got.error, run.draft, own);
      const here = await present(o.client, got.held.map(nameOf));
      if (got.held.some((i) => !here.has(i.element.id))) throw new Stop('elsewhere', 'Part of this map is held in another world already, so it cannot be saved in this one.');
      const now = landed(run.save, here);
      const there = got.held.map((i) => {
        const { again: _, ...row } = now.sent[i.element.id];
        const was = before[i.element.id] ?? leftBefore(run.draft, i);
        // In the world, and no record of when it was sent: what was drawn then is not known.
        return [i.element.id, { ...row, ...(was?.again ? { again: true } : {}), ...(was ? {} : { unknown: true }) }];
      });
      run.note({ ...now, sent: { ...now.sent, ...Object.fromEntries(there) } });
      left = left.filter((i) => !here.has(i.element.id));
    }
    done += batch.length;
    o.onStep?.({ at: 'rows', done, of: items.length });
  }
}

/** What an earlier save, given up, sent of an element it left in this world. */
function leftBefore(d: Draft, i: SaveItem): SentRow | undefined {
  const l = d.left?.[i.element.id];
  return l && l.world === d.world?.id ? { type: l.type, body: l.body, ...(l.also ? { also: l.also } : {}) } : undefined;
}

/** A batch with no answer whose rows are there has been written, and is on its way no more. With two of them out, which one it was is not known. */
function landed(save: DraftSave, here: ReadonlyMap<string, Row>): DraftSave {
  const l = save.lost;
  return l?.length === 1 && !l[0].passed && here.has(l[0].row) ? { ...save, lost: [] } : save;
}

const nameOf = (i: SaveItem): RowName => ({ id: i.element.id, type: i.type });

/** A row in the words of the screen: "“Ada” on the map", "the region “Reach”", "the new Location “Old mill”". */
function called(r: { type: string; name?: string | null; shape?: unknown }): string {
  const name = r.name?.trim();
  const named = name ? ` “${name}”` : '';
  if (r.type === 'map') return 'the map itself';
  if (r.type === 'pin') return `${name ? `“${name}”` : 'an element'} on the map`;
  if (r.type === 'marker') return 'a point of an outline';
  if (r.type === 'zone') return `the ${r.shape === 'line' ? 'line' : 'region'}${named}`;
  return `the new ${r.type[0].toUpperCase()}${r.type.slice(1)}${named}`;
}

/** "“Ada” on the map and 2 more were changed in Sikelia since". Who by is not said: it may have been this person, in another tool. */
function wasChanged(names: readonly string[], world: string | null): string {
  const what = several(names);
  return `${what[0].toUpperCase()}${what.slice(1)} ${names.length > 1 ? 'were' : 'was'} changed in ${world ?? 'the world'} since`;
}

function several(names: readonly string[]): string {
  return names.length > 1 ? `${names[0]} and ${(names.length - 1).toLocaleString('en-US')} more` : names[0];
}

const calledItem = (i: SaveItem) => called({ type: i.type, name: String(i.element.name ?? ''), shape: i.element.shape });

/** One row refused for what it says. A link to a row of this map means that row was just taken out: no fault of this one's. */
function refusal(item: SaveItem | null, error: BatchSlot['error'] | null, d: Draft, own: ReadonlySet<string>): Stop {
  if (!item) return new Stop('refused', 'OnlyWorlds did not take the map, and did not say why. Nothing of this step was saved.');
  const field = error?.param ?? undefined;
  const target = field ? item.element[field] : null;
  if (error?.code === 'invalid_link' && typeof target === 'string' && own.has(target)) return missing([{ id: target, type: field === 'map' ? 'map' : field === 'zone' ? 'zone' : String(item.element.element_type) }], field === 'map' ? 'the map itself' : 'part of the map', d);
  const gone = error?.code === 'invalid_link' && field ? goneWords(field, item, d.world?.name ?? 'the world') : null;
  return new Stop('row', gone ?? `OnlyWorlds did not take ${calledItem(item)}: ${error?.message ?? 'no reason given'}`, { row: { ...nameOf(item), ...(field ? { field } : {}) } });
}

/** A link to something no longer in the world, said by what it is to the person. */
function goneWords(field: string, item: SaveItem, world: string): string | null {
  if (field === 'location') return `The Location this map belongs to is no longer in ${world}. Take it off the map, then press Save.`;
  if (field === 'parent_map') return `The map this one lies in is no longer in ${world}. Take it off this map, then press Save.`;
  if (field !== 'element_id') return null;
  const name = String(item.element.name ?? '').trim();
  return `${name ? `“${name}”` : 'An element on this map'} is no longer in ${world}. Take it off the map, then press Save.`;
}

/** A region or a line with a date the server does not take, on a map kept before its card refused one. */
function tooFar(d: Draft): Stop | null {
  for (const z of d.zones) for (const at of ['start', 'end'] as const) {
    const date = z[at];
    if (typeof date === 'number' && !inRange(date)) return new Stop('row', dateTooFarWords(`the ${nounOf(z.shape)}`, z.name || null, at, date), { row: { id: z.id, type: 'zone' } });
  }
  return null;
}

function missing(rows: RowName[], what: string, d: Draft): Stop {
  return new Stop('missing', `Some of this map was taken out of ${d.world?.name ?? 'the world'} since: ${what}. Press Save again to put it back.`, { rows });
}

/** Which of these rows the world holds, each as it is now. */
async function present(client: WriteClient, rows: readonly RowName[]): Promise<Map<string, Row>> {
  const byType = new Map<string, string[]>();
  for (const r of rows) byType.set(r.type, [...(byType.get(r.type) ?? []), r.id]);
  const out = new Map<string, Row>();
  for (const [type, ids] of byType) for (const r of await client.byIds(type, ids)) out.set(r.id, { ...r, type });
  return out;
}

/** Every Pin and Marker on the map, whoever's, and these rows wherever they are. With no Map there, only the rows. */
async function readMap(client: WriteClient, map: string, rows: readonly RowName[]): Promise<Map<string, Row>> {
  const lies = (r: RowName) => r.type === 'pin' || r.type === 'marker';
  const held = await present(client, rows.filter((r) => !lies(r)));
  if (held.has(map)) for (const type of ['pin', 'marker']) for (const r of await client.list(type, { map })) held.set(r.id, { ...r, type });
  // A row of ours that lies on no map: its Map was deleted, and its link with it.
  for (const [id, r] of await present(client, rows.filter((r) => lies(r) && !held.has(r.id)))) held.set(id, r);
  return held;
}

/**
 * The map read back, put right where this draft's own later changes or a delete's emptied links ask for it,
 * and read again, until a reading finds nothing to do: then every row is there and lies as drawn, or the
 * save stops and says which does not.
 */
async function settle(run: Run, items: readonly SaveItem[], o: SaveOptions, hand: Hand): Promise<Pick<Saved, 'rows' | 'theirs' | 'stays'>> {
  const { client } = o;
  const { id } = run.draft;
  const own = new Set(items.map((i) => i.element.id));
  const taken = new Set<string>();
  for (let turn = 0; ; turn++) {
    o.onStep?.({ at: 'reading', done: 0, of: 1 });
    const off = takenOff(run.save.sent, items).filter((r) => !taken.has(r.id));
    const held = await readMap(client, id, [...items.map(nameOf), ...off]);
    const gone = items.filter((i) => !held.has(i.element.id));
    if (gone.length) throw missing(gone.map(nameOf), several(gone.map(calledItem)), run.draft);

    const standing = await stillThere(client, items, held, run.save.sent);

    const theirs: RowName[] = [];
    const changed: { item: SaveItem; fields: string[]; seq: number }[] = [];
    const patches: { item: SaveItem; patch: Record<string, unknown>; seq: number }[] = [];
    for (const item of items) {
      const row = held.get(item.element.id)!;
      const seq = seqOf(row);
      if (seq === null) throw new Stop('refused', 'OnlyWorlds did not say how this map stands now. Press Save again.');
      const r = readRow(run.save.sent[row.id], item.element, row, standing);
      if (Object.keys(r.patch).length) patches.push({ item, patch: r.patch, seq });
      if (r.changed.length) changed.push({ item, fields: r.changed, seq });
      if (r.theirs.length) theirs.push(nameOf(item));
    }
    const { out, stays } = await toTakeOff(run.save.sent, off, held, client, hand);

    if (!patches.length && !out.length) {
      if (changed.length) {
        // Every link a delete had emptied is set by now: one empty from here on is somebody's wish.
        const sent = Object.fromEntries(Object.entries(run.save.sent).map(([k, { again: _, ...row }]) => [k, row as SentRow]));
        for (const c of changed) sent[c.item.element.id] = { ...sent[c.item.element.id], told: { seq: c.seq, ours: { ...sent[c.item.element.id].told?.ours, ...Object.fromEntries(c.fields.map((k) => [k, c.item.element[k] ?? null])) } } };
        run.note({ ...run.save, sent });
        throw new Stop('changed', `${wasChanged(changed.map((c) => calledItem(c.item)), run.draft.world?.name ?? null)}, so the map there is not as you drew it. Press Save again to leave that as it is, or change it here first.`, { rows: changed.map((c) => nameOf(c.item)) });
      }
      o.onStep?.({ at: 'reading', done: 1, of: 1 });
      const type = new Map([...items.map(nameOf), ...off].map((r) => [r.id, r.type]));
      const rows = new Map<string, Row[]>();
      for (const r of held.values()) {
        const t = type.get(r.id) ?? str(r, 'type') ?? '';
        rows.set(t, [...(rows.get(t) ?? []), r]);
      }
      return { rows, theirs, stays };
    }
    if (turn >= TURNS) throw new Stop('changed', 'This map keeps changing in the world. Press Save again in a moment.');

    // Every value about to be written is in the record first, so that a cut leaves no doubt whose it is.
    if (patches.length) await run.keep({ ...run.save, sent: { ...run.save.sent, ...Object.fromEntries(patches.map(({ item }) => [item.element.id, sending(item, run.draft, run.save.sent[item.element.id])])) } });
    const of = patches.length + out.length;
    let done = 0;
    for (const { item, patch, seq } of patches) {
      o.onStep?.({ at: 'putting right', done: done++, of });
      const next = await theirsFirst(client.patch(item.type, item.element.id, patch, seq)).catch((e) => {
        if (isApi(e, 400) || isApi(e, 422)) throw refusal(item, { code: e.code ?? undefined, message: e.message, param: e.param }, run.draft, own);
        throw e;
      });
      if (next) run.sentRow(item.element.id, written(run.save.sent[item.element.id], patch, seqOf(next)));
    }
    for (const r of out) {
      o.onStep?.({ at: 'putting right', done: done++, of });
      // Met by somebody's write: the next reading says what is theirs.
      if ((await theirsFirst(client.delete(r.type, r.id, seqOf(held.get(r.id))!).then(() => true))) === null) break;
      taken.add(r.id);
    }
  }
}

/** What the drawing's empty links go to and is there, and has been all along: not made again since the links were set. */
async function stillThere(client: WriteClient, items: readonly SaveItem[], held: ReadonlyMap<string, Row>, sent: DraftSave['sent']): Promise<Set<string>> {
  const to = new Map(items.flatMap((i) => emptied(i.element, held.get(i.element.id)!)).map((r) => [r.id, r]));
  const others = await present(client, [...to.values()].filter((r) => !held.has(r.id)));
  return new Set([...to.keys()].filter((id) => (held.has(id) || others.has(id)) && !sent[id]?.again));
}

/** Rows sent and since taken off the draft: which go, and which stay (a new element, or one somebody has touched). */
async function toTakeOff(sent: DraftSave['sent'], off: readonly RowName[], held: ReadonlyMap<string, Row>, client: WriteClient, hand: Hand): Promise<{ out: RowName[]; stays: Stays[] }> {
  const here = off.filter((r) => held.has(r.id));
  const keep = new Set(here.filter((r) => !isMapRow(r.type) || seqOf(held.get(r.id)) === null || touched(sent[r.id], held.get(r.id)!, hand)).map((r) => r.id));
  // A Zone and its points go together, or stay together.
  for (const z of here.filter((r) => r.type === 'zone')) {
    const points = here.filter((r) => r.type === 'marker' && sent[r.id].body.zone === z.id);
    if (!keep.has(z.id) && !points.some((p) => keep.has(p.id)) && !(await strangers(client, z, sent)).length) continue;
    for (const r of [z, ...points]) keep.add(r.id);
  }
  const named = (r: RowName): Stays => ({ ...r, name: str(held.get(r.id), 'name') ?? '', ...(r.type === 'zone' ? { shape: held.get(r.id)?.shape } : {}) });
  // A Zone's points are said with it.
  const alone = (r: RowName) => r.type !== 'marker' || !keep.has(String(sent[r.id].body.zone));
  return { out: here.filter((r) => !keep.has(r.id)), stays: here.filter((r) => keep.has(r.id) && alone(r)).map(named) };
}

/** What links to a row of the map and is no part of the map this draft drew: an element it made is the world's by now. */
async function strangers(client: WriteClient, r: RowName, sent: DraftSave['sent'], source?: string): Promise<RowName[]> {
  try {
    return (await client.backlinks(r.type, r.id, source)).filter((b) => !sent[b.id] || !isMapRow(sent[b.id].type)).map((b) => ({ id: b.id, type: b.type }));
  } catch (e) {
    if (isApi(e, 404) || isApi(e, 410)) return [];
    throw e;
  }
}

/** A write on a seq just read, met by someone else's in the moment between: theirs stays, and this answers null. */
async function theirsFirst<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (isApi(e, 412) || isApi(e, 404) || isApi(e, 410)) return null;
    throw e;
  }
}

/**
 * A save given up for good: the Pins, points and Zones it put on the map are taken out, then the Map, then
 * the picture. The elements it made stay in the world, and the words name them. When anybody else has changed
 * any of those rows, put something of theirs on the map, or linked to it, nothing is taken out. The draft
 * stays on the computer, as one never saved. Cut short, it is pressed again and goes on.
 */
export async function giveUpSave(draft: Draft, o: SaveOptions): Promise<GaveUp> {
  const run = new Run(draft, o, GIVING_UP);
  const { client } = o;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  try {
    const world = draft.save?.world ?? draft.world?.id;
    if (!world) return { ok: true, draft, stays: [], words: null, notKept: null };
    if (draft.save?.done) throw new Stop('done', 'This map is whole in its world. To take it out, delete it there.');
    await run.keep();
    const hand = await inWorld(client, world);
    for (let turn = 0; ; turn++) {
      await takeOut(run, o, hand);
      if (!run.draft.save) return { ok: true, draft: run.draft, stays: [], words: null, notKept: run.notKept };
      if (run.save.picture.sent) {
        // From here on the picture may be gone: a save pressed now sends it again.
        if (run.save.picture.url) await run.keep({ ...run.save, picture: { sent: true, url: null } });
        await removePicture(client, pictureKey(world, draft.id, draft.picture.type), mapRows(run.save.sent).length > 0, sleep);
        run.note({ ...run.save, picture: { sent: false, url: null } });
      }
      const { lost, sent } = run.save;
      // Looked for once more, whatever is known: a batch with no answer may have been written while the rest
      // was taken out, after it was read and before the Map went.
      const late = await present(client, mapRows(sent));
      if (late.size && turn < TURNS) continue;
      const waits = Math.max(0, ...(lost ?? []).map((l) => l.at + LANDS_WITHIN_MS - Date.now()));
      if (late.size || waits > 0) throw new Stop('wait', `What had reached the world is taken out. The last part sent was never answered, and may still arrive. Press Give up again in ${minutes(waits)} to finish.`);
      break;
    }

    const { sent } = run.save;
    const here = await present(client, Object.entries(sent).filter(([, s]) => !isMapRow(s.type)).map(([id, s]) => ({ id, type: s.type })));
    const stays = [...here.values()].map((r) => ({ id: r.id, type: sent[r.id].type, name: str(r, 'name') ?? '' }));
    const left = { ...draft.left, ...Object.fromEntries(stays.map((s) => [s.id, { ...sent[s.id], world }])) };
    await run.put({ ...run.draft, save: null, ...(Object.keys(left).length ? { left } : {}) });
    return { ok: true, draft: run.draft, stays, words: staysWords(stays.map((s) => s.name), draft.world?.name ?? null), notKept: run.notKept };
  } catch (e) {
    return run.stopped(e);
  }
}

const minutes = (ms: number) => {
  const n = Math.max(1, Math.ceil(ms / 60_000));
  return n === 1 ? 'a minute' : `${n} minutes`;
};

const mapRows = (sent: DraftSave['sent']): RowName[] => Object.entries(sent).filter(([, s]) => isMapRow(s.type)).map(([id, s]) => ({ id, type: s.type }));

/** The rows of the map the draft draws, by its own ids. */
const drawn = (d: Draft): RowName[] => [{ id: d.id, type: 'map' }, ...d.zones.map((z) => ({ id: z.id, type: 'zone' })), ...[...d.pins, ...d.sketches].map((p) => ({ id: p.id, type: 'pin' })), ...d.markers.map((k) => ({ id: k.id, type: 'marker' }))];

/** The Map and what this draft put on it, out of the world: all of it, or, when somebody else has a hand in it, none. */
async function takeOut(run: Run, o: SaveOptions, hand: Hand): Promise<void> {
  const { client } = o;
  const { sent } = run.save;
  const map = { id: run.draft.id, type: 'map' };
  const ids = mapRows(sent);
  const world = run.draft.world?.name ?? 'the world';
  // The draft knows what it draws without any note: what is there of that and was never noted is not taken for nothing.
  const unnoted = [...(await present(client, drawn(run.draft).filter((r) => !sent[r.id]))).values()].map((r) => ({ id: r.id, type: String(r.type) }));
  if (unnoted.length) throw new Stop('elsewhere', `Part of this map is in ${world}, and this browser has no note of sending it, so nothing was taken out. You can delete it there yourself.`, { rows: unnoted });
  if (!ids.length) return;
  const here = await readMap(client, map.id, ids);
  const now = landed(run.save, here);
  if (now !== run.save) await run.keep(now);

  // A give up cut short, or a batch come late, may have left rows with no Map: then it is only they that stay.
  const stays = here.has(map.id) ? `so nothing was taken out: the map stays in ${world}. You can delete it there yourself` : `so what is left of the map stays in ${world}. You can delete that there yourself`;
  const stay = (rows: RowName[], what: string) => new Stop('elsewhere', `${what}, ${stays}.`, { rows });
  const others = [...here.values()].filter((r) => !sent[r.id]).map((r) => ({ id: r.id, type: String(r.type) }));
  if (others.length) throw stay(others, 'Something else was put on this map since');
  const theirs = ids.filter((r) => here.has(r.id) && touched(sent[r.id], here.get(r.id)!, hand));
  if (theirs.length) throw stay(theirs, wasChanged(theirs.map((r) => called({ type: r.type, name: str(here.get(r.id), 'name'), shape: here.get(r.id)?.shape })), world));
  for (const r of ids) {
    if (!here.has(r.id) || (r.type !== 'map' && r.type !== 'zone')) continue;
    const links = await strangers(client, r, sent);
    if (links.length) throw stay(links, `Something else in the world now links to ${called({ type: r.type, name: str(here.get(r.id), 'name'), shape: here.get(r.id)?.shape })}`);
  }

  const out = outOrder(ids.filter((r) => here.has(r.id)));
  let done = 0;
  for (const r of out) {
    o.onStep?.({ at: 'taking out', done: done++, of: out.length });
    const seq = seqOf(here.get(r.id));
    if (seq === null) throw new Stop('refused', 'OnlyWorlds did not say how this map stands now. Press Give up again.');
    // Asked once more at the last moment: taking out the rest may have been long.
    const late = r.type === 'map' ? await strangers(client, r, sent) : [];
    if (late.length) throw new Stop('elsewhere', `Something else was put on this map just now, so the map stays in ${world}. What you had put on it is taken out.`, { rows: late });
    await client.delete(r.type, r.id, seq).catch((e) => {
      throw isApi(e, 412) ? new Stop('elsewhere', 'This map was changed in the world just now. Press Give up again.', { rows: [r], error: e }) : e;
    });
  }
}

/** `sentRows`: something of the map had been sent, not its picture alone. */
async function removePicture(client: WriteClient, key: string, sentRows: boolean, sleep: (ms: number) => Promise<void>): Promise<void> {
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
      throw new Stop('wait', sentRows ? 'The map is out of the world. OnlyWorlds is still settling its picture. Press Give up again in ten minutes.' : NOTHING_THERE_LINE, { error: e });
    }
  }
}
