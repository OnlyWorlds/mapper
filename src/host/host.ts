// An app that holds this page can hand it the world of the folder it has open: one object on `window`, put
// there before this page's code runs. Found at the start, that world is the only one shown, and the page only
// looks; not found, this is the mapper on the web. The answer's shape is checked before anything is made of it.
import { PictureSaid, type HeldPicture } from '../view/picture';
import type { Folder } from './folder';
import { HOST_GONE, HOST_NONE, HOST_UNREADABLE, NOT_IN_FOLDER, NOT_SHOWN } from './words';

/** A file of the world's folder: its path from there, with forward slashes. No bytes: another program holds it just now. */
export interface HostFile {
  path: string;
  bytes: Uint8Array | null;
}

export type HostAnswer =
  /**
   * `world` says which world it is, in the host's own word: another value is another world, whatever its name or id.
   * `unlisted`: folders that are there and could not be listed just now, so `files` may lack what is in them.
   */
  | { state: 'open'; world: string; name: string; stamp: string; files: HostFile[]; unlisted?: string[] }
  | { state: 'none' | 'gone' | 'unreadable' };

export type HostPictureAnswer = { state: 'ok'; type: string; w: number; h: number; bytes: Uint8Array } | { state: 'none' | 'refused' | 'gone' };

export interface OwHost {
  world(): Promise<HostAnswer>;
  /** Called back when the world may have changed since the last answer. */
  onLook(cb: () => void): void;
  /** The picture a Map has in the folder, asked for by the Map's id. Absent where the app has no such road. */
  picture?(world: string, id: string): Promise<HostPictureAnswer>;
}

/** What the page shows of an answer: the world, with how many of its folders nothing is known of, or one line in its place. */
export type HostRead = { state: 'open'; world: string; folder: Folder; unlisted: number } | { state: 'said'; line: string };

export function findHost(on: unknown): OwHost | null {
  const host = (on as { owHost?: Partial<OwHost> | null }).owHost;
  return host && typeof host.world === 'function' && typeof host.onLook === 'function' ? (host as OwHost) : null;
}

const said = (line: string): HostRead => ({ state: 'said', line });

/** The files of a world as they were last read, by path. */
export interface HadFiles {
  world: string;
  bytes: ReadonlyMap<string, Uint8Array>;
}

/**
 * The host's answer, read, and its files as the next answer may need them (null where it is no world's). It never
 * throws: a host that fails to answer is a folder that cannot be reached. `had`: a file named with no bytes is
 * held by another program and not gone, and one not named may be in a folder that could not be listed; each is
 * read as it last was in this world.
 */
export async function readHost(host: OwHost, had: HadFiles | null = null): Promise<{ read: HostRead; files: HadFiles | null }> {
  const none = (line: string) => ({ read: said(line), files: null });
  let a: { state?: unknown; world?: unknown; files?: unknown; unlisted?: unknown } | null;
  try {
    a = (await host.world()) as typeof a;
  } catch (err) {
    console.warn('the app did not answer', err);
    return none(HOST_GONE);
  }
  if (a?.state === 'none') return none(HOST_NONE);
  if (a?.state === 'gone') return none(HOST_GONE);
  if (a?.state !== 'open' || typeof a.world !== 'string' || !Array.isArray(a.files)) return none(HOST_UNREADABLE);
  const { world } = a;
  const last = had?.world === world ? had.bytes : null;
  const bytes = new Map<string, Uint8Array>();
  // One held and never read before is read as an empty one, so it is counted with those that could not be read.
  const files = (a.files as (Partial<HostFile> | null)[]).flatMap((f) => {
    if (typeof f?.path !== 'string') return [];
    const got = f.bytes instanceof Uint8Array ? f.bytes : last?.get(f.path);
    if (got) bytes.set(f.path, got);
    return [{ path: f.path, bytes: got ?? new Uint8Array() }];
  });
  const named = new Set(files.map((f) => f.path));
  let unlisted = 0;
  for (const path of new Set(Array.isArray(a.unlisted) ? a.unlisted.filter((p): p is string => typeof p === 'string') : [])) {
    const under = (file: string) => file.startsWith(`${path}/`);
    for (const [file, was] of last ?? []) {
      if (!under(file) || named.has(file)) continue;
      named.add(file);
      bytes.set(file, was);
      files.push({ path: file, bytes: was });
    }
    if (![...named].some(under)) unlisted++;
  }
  const answer = (read: HostRead) => ({ read, files: { world, bytes } });
  if (!files.some((f) => f.path === 'world.json')) return answer(said(HOST_GONE));
  try {
    // Read in an app alone: the mapper on the web never asks for this part of its code.
    const { Folder } = await import('./folder');
    const folder = await Folder.open(files);
    return answer(folder ? { state: 'open', world, folder, unlisted } : said(HOST_UNREADABLE));
  } catch (err) {
    console.warn('the app handed over a world that did not open', err);
    return answer(said(HOST_UNREADABLE));
  }
}

/**
 * Reads the host's world now and each time it says to look. `show` is told whether its reading is still the
 * newest one: it asks that before it changes the page, so a slower earlier answer never takes a later one's place,
 * nor do its files.
 */
export function followHost(host: OwHost, show: (read: HostRead, newest: () => boolean) => Promise<void>): void {
  let last = 0;
  let had: HadFiles | null = null;
  const look = async () => {
    const mine = ++last;
    const newest = () => mine === last;
    const { read, files } = await readHost(host, had);
    if (!newest()) return;
    had = files;
    await show(read, newest);
  };
  host.onLook(() => void look());
  void look();
}

/** A Map's picture out of the folder. Throws what the page says in its place. */
export async function pictureInFolder(host: OwHost, world: string, map: string): Promise<HeldPicture> {
  if (typeof host.picture !== 'function') throw new PictureSaid(NOT_SHOWN, false);
  const a = (await host.picture(world, map).catch(() => null)) as Partial<Extract<HostPictureAnswer, { state: 'ok' }>> | null;
  if (a?.state === 'ok' && a.bytes instanceof Uint8Array && typeof a.type === 'string' && [a.w, a.h].every((n) => Number.isInteger(n) && n! > 0)) {
    return { blob: new Blob([a.bytes as Uint8Array<ArrayBuffer>], { type: a.type }), w: a.w!, h: a.h! };
  }
  if ((a?.state as string | undefined) === 'refused') throw new PictureSaid(NOT_SHOWN, false);
  throw new PictureSaid(NOT_IN_FOLDER, true);
}
