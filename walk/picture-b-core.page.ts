// The tiny page of walk/picture-b-core.mjs: the parts under "bring your own picture", with no screen,
// on `window.core` for the walk to call.
import * as draft from '../src/core/draft';
import * as plan from '../src/core/draft-save';
import { ReadQueue } from '../src/net/api';
import { DRAFT_DB, DraftStore } from '../src/net/drafts';
import { WriteClient } from '../src/net/write';
import { PictureRefused, readyPicture } from '../src/view/ready-picture';
import { giveUpSave, saveDraft } from '../src/work/save-draft';

/** A canvas and its picture, in an engine with no OffscreenCanvas too. */
const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const picture = (c: HTMLCanvasElement, type: string) => new Promise<Blob | null>((done) => c.toBlob(done, type, 0.9));

const store = new DraftStore();
const client = (key: string, pin: string | null) => new WriteClient({ key, pin, queue: new ReadQueue(), timeoutMs: 8000 });
Object.assign(window, { canvas, picture, core: { ...draft, ...plan, DRAFT_DB, DraftStore, PictureRefused, readyPicture, saveDraft, giveUpSave, store, client } });
