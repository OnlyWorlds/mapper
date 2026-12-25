// The files of a world's folder as the source of the page's reads. The SDK's folder source answers them, as the
// server would answer the folder's owner. It leaves out one word of a Map that only a folder has: the file its
// picture is in (`image_media_id`). That is read here, from the very file the source says it served the Map
// from, since a folder can hold an id twice, and rides on the Map's row under a symbol (core/kinds.ts).
import { folderFetch, type OwFolderReadReport } from '@onlyworlds/sdk/folder';
import { PICTURE_FILE } from '../core/kinds';
import type { Row } from '../core/types';

/** One file of the world's folder: its path from that folder, with forward slashes. */
export interface FolderFile {
  path: string;
  bytes: Uint8Array;
}

/** The key of the picture's file as a Map's own file writes it, or null. */
function pictureKey(bytes: Uint8Array): string | null {
  try {
    const key = (JSON.parse(new TextDecoder().decode(bytes)) as { image_media_id?: unknown }).image_media_id;
    return typeof key === 'string' && key.trim() ? key : null;
  } catch {
    return null;
  }
}

export class Folder {
  private constructor(
    /** The SDK's own source, handed to its client as it is: wrapped, the client no longer knows it for a folder's. */
    readonly fetch: typeof globalThis.fetch,
    private readonly report: OwFolderReadReport,
    private readonly pictures: ReadonlyMap<string, string>,
  ) {}

  /** The folder read once, or null where it holds no world that can be read. */
  static async open(files: readonly FolderFile[]): Promise<Folder | null> {
    let report: OwFolderReadReport | null = null;
    const source = folderFetch(files.map((f) => ({ path: f.path, data: f.bytes })), { onRead: (r) => (report = r) });
    // The source reads its files at the first question it is asked.
    await source('/api/v2/health/');
    const got = report as OwFolderReadReport | null;
    if (!got?.world) return null;
    const byPath = new Map(files.map((f) => [f.path, f.bytes]));
    const pictures = new Map<string, string>();
    for (const s of got.served) {
      const key = s.type === 'map' ? pictureKey(byPath.get(s.path)!) : null;
      if (key !== null) pictures.set(s.id, key);
    }
    return new Folder(source, got, pictures);
  }

  /** Map rows as the source served them, each that has a picture's file with its key. */
  withPictures(maps: Row[]): Row[] {
    for (const m of maps) {
      const key = this.pictures.get(m.id);
      if (key !== undefined) Object.defineProperty(m, PICTURE_FILE, { value: key, enumerable: true });
    }
    return maps;
  }

  /** How many elements of a type the source says it served. */
  served(type: string): number {
    return this.report.served.filter((s) => s.type === type).length;
  }

  /** Files that should hold an element and do not. A second file of one id is none of them: its element is here. */
  get unread(): number {
    return this.report.skipped.filter((s) => s.reason !== 'duplicate' && s.reason !== 'extension').length;
  }
}
