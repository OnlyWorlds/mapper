// An app that holds this page can hand it the world of the folder it has open: one object on `window`, put
// there before this page's code runs. Found at the start, that world is the only one shown, and the page only
// looks; not found, this is the mapper on the web. The answer's shape is checked before anything is made of it.
import { PictureSaid, type HeldPicture } from '../view/picture';
import type { Folder, FolderFile } from './folder';
import { HOST_GONE, HOST_NONE, HOST_UNREADABLE, NOT_IN_FOLDER, NOT_SHOWN } from './words';

export type HostAnswer =
  /** `world` says which world it is, in the host's own word: another value is another world, whatever its name or id. */
  | { state: 'open'; world: string; name: string; stamp: string; files: FolderFile[] }
  | { state: 'none' | 'gone' | 'unreadable' };

export type HostPictureAnswer = { state: 'ok'; type: string; w: number; h: number; bytes: Uint8Array } | { state: 'none' | 'refused' | 'gone' };

export interface OwHost {
  world(): Promise<HostAnswer>;
  /** Called back when the world may have changed since the last answer. */
  onLook(cb: () => void): void;
  /** The picture a Map has in the folder, asked for by the Map's id. Absent where the app has no such road. */
  picture?(world: string, id: string): Promise<HostPictureAnswer>;
}

/** What the page shows of an answer: the world, or one line in its place. */
export type HostRead = { state: 'open'; world: string; folder: Folder } | { state: 'said'; line: string };

export function findHost(on: unknown): OwHost | null {
  const host = (on as { owHost?: Partial<OwHost> | null }).owHost;
  return host && typeof host.world === 'function' && typeof host.onLook === 'function' ? (host as OwHost) : null;
}

const said = (line: string): HostRead => ({ state: 'said', line });

/** The host's answer, read. It never throws: a host that fails to answer is a folder that cannot be reached. */
export async function readHost(host: OwHost): Promise<HostRead> {
  let a: { state?: unknown; world?: unknown; files?: unknown } | null;
  try {
    a = (await host.world()) as typeof a;
  } catch (err) {
    console.warn('the app did not answer', err);
    return said(HOST_GONE);
  }
  if (a?.state === 'none') return said(HOST_NONE);
  if (a?.state === 'gone') return said(HOST_GONE);
  if (a?.state !== 'open' || typeof a.world !== 'string' || !Array.isArray(a.files)) return said(HOST_UNREADABLE);
  // A file whose bytes are none is read as an empty one, so it is counted with those that could not be read.
  const files = (a.files as (Partial<FolderFile> | null)[]).flatMap((f) => (typeof f?.path === 'string' ? [{ path: f.path, bytes: f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array() }] : []));
  if (!files.some((f) => f.path === 'world.json')) return said(HOST_GONE);
  try {
    // Read in an app alone: the mapper on the web never asks for this part of its code.
    const { Folder } = await import('./folder');
    const folder = await Folder.open(files);
    return folder ? { state: 'open', world: a.world, folder } : said(HOST_UNREADABLE);
  } catch (err) {
    console.warn('the app handed over a world that did not open', err);
    return said(HOST_UNREADABLE);
  }
}

/**
 * Reads the host's world now and each time it says to look. `show` is told whether its reading is still the
 * newest one: it asks that before it changes the page, so a slower earlier answer never takes a later one's place.
 */
export function followHost(host: OwHost, show: (read: HostRead, newest: () => boolean) => Promise<void>): void {
  let last = 0;
  const look = async () => {
    const mine = ++last;
    const newest = () => mine === last;
    const read = await readHost(host);
    if (newest()) await show(read, newest);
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
