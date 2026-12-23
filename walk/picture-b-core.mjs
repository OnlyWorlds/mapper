// "Bring your own picture" without its screen: what only a browser shows. A tiny page
// (walk/picture-b-core.page.ts, built here into .scratch) is served with the host's own headers, so under
// the page's own policy, and drives the store, the picture made ready and the save against the played
// server. No request leaves the machine.
// Firefox is asked one thing: that a picture it would hand back as noise is refused.
//   node walk/picture-b-core.mjs [chromium|webkit|firefox]   (all three when none is named)
// MAPPER_PORT another port. SHOW=1 prints every check. Exits 1 on any failed check.
import { chromium, firefox, webkit } from '@playwright/test';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import { playedKeel, routeKeel } from './keel.mjs';
import { serve } from './serve.mjs';

const OUT = resolve('.scratch/picture-b-core');
const PORT = Number(process.env.MAPPER_PORT ?? 4312);
const W = '0195e000-0000-7000-8000-000000000001';
const ADA = '0195e000-0000-7000-8000-000000000003';
const KEY = 'ow_w_owner000000000000000000000000';
const PIN = '4821';
const ROWS = 12;

rmSync(OUT, { recursive: true, force: true });
await build({ configFile: false, logLevel: 'error', publicDir: false, build: { outDir: OUT, emptyOutDir: true, minify: false, lib: { entry: resolve('walk/picture-b-core.page.ts'), formats: ['es'], fileName: () => 'page.js' } } });
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/index.html`, '<!doctype html><meta charset="utf-8"><title>core</title><script type="module" src="/page.js"></script>');
copyFileSync('public/_headers', `${OUT}/_headers`);

let checks = 0;
const fails = [];

/** A JPEG's camera and place data: an EXIF block with a maker, a turn (6: the top is at the right) and a GPS position. */
function exif(orientation) {
  const t = Buffer.alloc(200);
  t.write('MM\0*', 0, 'latin1');
  t.writeUInt32BE(8, 4);
  t.writeUInt16BE(3, 8);
  const entry = (at, tag, type, n, value) => {
    t.writeUInt16BE(tag, at);
    t.writeUInt16BE(type, at + 2);
    t.writeUInt32BE(n, at + 4);
    if (type === 3) t.writeUInt16BE(value, at + 8);
    else if (typeof value === 'string') t.write(value, at + 8, 'latin1');
    else t.writeUInt32BE(value, at + 8);
  };
  entry(10, 0x010f, 2, 12, 60); // Make
  entry(22, 0x0112, 3, 1, orientation);
  entry(34, 0x8825, 4, 1, 80); // GPS block
  t.write('SPYCAMERA01\0', 60, 'latin1');
  t.writeUInt16BE(4, 80);
  entry(82, 1, 2, 2, 'N\0');
  entry(94, 2, 5, 3, 140);
  entry(106, 3, 2, 2, 'E\0');
  entry(118, 4, 5, 3, 164);
  [52, 1, 22, 1, 12, 1, 4, 1, 53, 1, 30, 1].forEach((v, i) => t.writeUInt32BE(v, 140 + i * 4));
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
}

/** The names of a WebP's chunks, or of a JPEG's segments: where such data would sit. */
function parts(b) {
  const out = [];
  if (b.toString('latin1', 0, 4) === 'RIFF') for (let i = 12; i + 8 <= b.length; i += 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) & 1)) out.push(b.toString('latin1', i, i + 4).trim());
  else for (let i = 2; i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda; i += 2 + b.readUInt16BE(i + 2)) out.push(b[i + 1].toString(16));
  return out;
}

async function walk(which, site) {
  const from = Date.now();
  const check = (label, ok, detail = '') => {
    checks++;
    if (process.env.SHOW || !ok) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${label}${detail ? `: ${detail}` : ''}`);
    if (!ok) fails.push(`${which} ${label}`);
  };
  const browser = await (which === 'webkit' ? webkit : chromium).launch();
  try {
    const ctx = await browser.newContext();
    let keel;
    const fresh = () => {
      keel = playedKeel({ worlds: [{ id: W, name: 'Sikelia', pin: PIN, owner: 'acc', rows: { character: [{ id: ADA, name: 'Ada' }] } }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
    };
    fresh();
    // The route is made once; each run brings a server of its own.
    await routeKeel(ctx, { handle: (r) => keel.handle(r) });
    const page = await ctx.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|status of 4|status of 5/.test(m.text()) && errors.push(m.text()));
    page.on('request', (r) => requests.push(r.url()));
    const open = async () => {
      await page.goto(`${site.url}/`);
      await page.waitForFunction(() => !!window.core);
    };
    await open();

    // ---- the picture made ready
    const plain = Buffer.from(await page.evaluate(async () => {
      const c = window.canvas(300, 200);
      const g = c.getContext('2d');
      g.fillStyle = '#c00';
      g.fillRect(0, 0, 150, 200);
      g.fillStyle = '#00c';
      g.fillRect(150, 0, 150, 200);
      return [...new Uint8Array(await (await window.picture(c, 'image/jpeg')).arrayBuffer())];
    }));
    const ready = (bytes) => page.evaluate(async (b) => {
      const { core } = window;
      try {
        const r = await core.readyPicture(new Blob([new Uint8Array(b)]));
        const bmp = await createImageBitmap(r.blob);
        const c = window.canvas(bmp.width, bmp.height);
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0);
        const at = (x, y) => [...g.getImageData(Math.floor(x * bmp.width), Math.floor(y * bmp.height), 1, 1).data];
        return { type: r.type, width: r.width, height: r.height, size: [bmp.width, bmp.height], corner: at(0.1, 0.1), far: at(0.9, 0.9), bytes: [...new Uint8Array(await r.blob.arrayBuffer())] };
      } catch (e) {
        return { refused: e.why, words: e.message };
      }
    }, [...bytes]);
    const secret = /Exif|SPYCAMERA|GPS|http:\/\/ns\.adobe/;
    for (const turn of [1, 6]) {
      const shot = Buffer.concat([plain.subarray(0, 2), exif(turn), plain.subarray(2)]);
      check(`the photo going in (turn ${turn}) carries camera and place data`, secret.test(shot.toString('latin1')) && parts(shot).includes('e1'));
      const r = await ready(shot);
      const out = Buffer.from(r.bytes ?? []);
      const found = parts(out);
      check(`a JPEG with a GPS position comes out with none (turn ${turn})`, out.length > 0 && !secret.test(out.toString('latin1')) && !found.some((p) => ['EXIF', 'XMP', 'e1'].includes(p)), `${r.type}, ${found}`);
      const want = turn === 6 ? [200, 300] : [300, 200];
      check(`its size is the size said, turned upright where the camera was (turn ${turn})`, r.width === want[0] && r.height === want[1] && r.size.join() === want.join(), `${r.width} × ${r.height}`);
      check(`and it is the same picture (turn ${turn})`, r.corner?.[0] > 150 && r.corner[2] < 80 && r.far[2] > 150 && r.far[0] < 80, `${r.corner} / ${r.far}`);
      check(`as WebP, or as JPEG where the engine makes no WebP (turn ${turn})`, r.type === 'image/webp' || (which === 'webkit' && r.type === 'image/jpeg'), r.type);
    }
    const wide = await page.evaluate(async () => {
      const c = window.canvas(9000, 450);
      const g = c.getContext('2d');
      g.fillStyle = '#284';
      g.fillRect(0, 0, 9000, 450);
      const r = await window.core.readyPicture(await window.picture(c, 'image/png'));
      const b = await createImageBitmap(r.blob);
      return [r.width, r.height, b.width, b.height, r.bytes === r.blob.size && r.bytes < 15_000_000];
    });
    check('a picture 9000 wide comes out 8192 wide, its form kept', wide.join() === '8192,410,8192,410,true', wide.join());
    const gif = await ready(Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1'));
    const broken = await ready(plain.subarray(0, 40));
    const vast = await ready(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x4e, 0x20, 0, 0, 0x4e, 0x20]), Buffer.alloc(9)]));
    check('a small file that says it is 20,000 by 20,000 is refused by its header', vast.refused === 'large' && /100 million/.test(vast.words), JSON.stringify(vast));
    check('a file of another kind, and a damaged one, are refused in words', gif.refused === 'type' && /PNG, JPEG, WebP or AVIF/.test(gif.words) && broken.refused === 'unreadable', `${gif.words} / ${broken.words}`);

    // ---- the store
    requests.length = 0;
    const made = await page.evaluate(async ([w, ada]) => {
      const { core } = window;
      const c = window.canvas(640, 480);
      c.getContext('2d').fillRect(0, 0, 640, 480);
      const pic = await core.readyPicture(await window.picture(c, 'image/png'));
      let d = core.newDraft({ name: 'Coast', picture: pic, world: { id: w, name: 'The Hidden Coast', private: true } });
      const said = [await core.store.create(d, pic.blob)];
      d = core.addPin(d, { id: ada, type: 'character', name: 'Ada' }, 10, 20).draft;
      said.push(await core.store.put(d));
      d = core.addZone(core.addSketch(d, 'Old mill', 30, 40).draft, 'polygon', [[1, 1], [90, 1], [90, 90]], { name: 'Reach' }).draft;
      said.push(await core.store.put(d));
      return { said, kept: core.keptForm(d), type: pic.type, bytes: [...new Uint8Array(await pic.blob.arrayBuffer())] };
    }, [W, ADA]);
    check('a map is kept after every act', made.said.every((a) => a.ok), JSON.stringify(made.said));
    check('from the file to the store, no request was sent', requests.length === 0, requests.join());
    await page.reload();
    await page.waitForFunction(() => !!window.core);
    const back = await page.evaluate(async (id) => {
      const { core } = window;
      const list = await core.store.list();
      const got = await core.store.read(id);
      const raw = await new Promise((ok) => {
        const r = indexedDB.open(core.DRAFT_DB);
        r.onsuccess = () => {
          const q = r.result.transaction('drafts').objectStore('drafts').getAll();
          q.onsuccess = () => (r.result.close(), ok(JSON.stringify(q.result)));
        };
      });
      const blob = got.value.picture;
      return { list: list.value, draft: got.value.draft, isBlob: blob instanceof Blob, type: blob.type, bytes: [...new Uint8Array(await blob.arrayBuffer())], raw };
    }, made.kept.id);
    check('it is there after a reload, its Pins, sketches, zones and names as they were', JSON.stringify(back.draft) === JSON.stringify(made.kept) && back.list.length === 1 && back.list[0].pins === 2);
    check('its picture too, a Blob, byte for byte', back.isBlob && back.type === made.type && back.bytes.join() === made.bytes.join(), `${back.type}, ${back.bytes.length} bytes`);
    check('a private world’s names are nowhere in the store, what was typed on the map is', !/Ada|Hidden Coast/.test(back.raw) && /Old mill/.test(back.raw) && back.raw.includes(ADA));
    const tabs = await page.evaluate(async (id) => {
      const { core } = window;
      const other = new core.DraftStore();
      const a = (await core.store.read(id)).value.draft;
      const b = (await other.read(id)).value.draft;
      const first = await other.put(core.renameMap(b, 'Theirs'));
      const second = await core.store.put(core.renameMap(a, 'Mine'));
      const now = (await core.store.read(id)).value.draft.name;
      const after = await core.store.put(core.renameMap(a, 'Mine, read again'));
      await other.read(id);
      await other.put(core.renameMap(b, 'Theirs again'));
      const kept = [await core.store.delete(id), await core.store.delete(id, true)].map((x) => x.why);
      await core.store.list();
      kept.push((await core.store.delete(id, true)).why, (await core.store.delete(id)).ok);
      const gone = await other.put(b);
      return { first: first.ok, second: second.why, now, after: after.ok, kept: kept.join(), gone: gone.why, left: (await core.store.list()).value.length, none: (await core.store.read(id)).value };
    }, made.kept.id);
    check('a tab that is behind another never writes over it, nor deletes what it has not seen, nor brings back a map deleted there', tabs.kept === 'elsewhere,elsewhere,elsewhere,true' && tabs.first && tabs.second === 'elsewhere' && tabs.now === 'Theirs' && tabs.after && tabs.gone === 'elsewhere' && tabs.left === 0 && tabs.none === null, JSON.stringify(tabs));
    if (which === 'chromium') {
      // In a visit of its own: the engine remembers for a while how much room it last found.
      const small = await browser.newContext();
      const p = await small.newPage();
      await p.goto(`${site.url}/`);
      await p.waitForFunction(() => !!window.core);
      await (await small.newCDPSession(p)).send('Storage.overrideQuotaForOrigin', { origin: site.url, quotaSize: 200_000 });
      const full = await p.evaluate(async () => {
        const { core } = window;
        const d = core.newDraft({ name: 'Big', picture: { width: 1, height: 1, type: 'image/webp', bytes: 1 } });
        const said = await core.store.create(d, new Blob(Array.from({ length: 48 }, () => crypto.getRandomValues(new Uint8Array(65536)))));
        return { said, then: await core.store.put(core.renameMap(d, 'Bigger')), left: (await core.store.list()).value.length };
      });
      check('a full store says so, at the acts after it too, and keeps nothing by halves', full.said.why === 'full' && full.then.why === 'full' && full.left === 0, JSON.stringify(full));
      await small.close();
    }

    if (which === 'webkit') {
      // The runs above are WebKit's private window, which keeps no Blob (the store keeps the bytes there).
      // An ordinary window, with a profile on disk, keeps the Blob itself.
      const dir = resolve('.scratch/picture-b-core-profile');
      rmSync(dir, { recursive: true, force: true });
      const own = await webkit.launchPersistentContext(dir);
      const p = await own.newPage();
      const ready2 = () => p.waitForFunction(() => !!window.core);
      await p.goto(`${site.url}/`);
      await ready2();
      const id = await p.evaluate(async () => {
        const { core } = window;
        const d = core.newDraft({ name: 'Own', picture: { width: 1, height: 1, type: 'image/webp', bytes: 3 } });
        const said = await core.store.create(d, new Blob(['abc'], { type: 'image/webp' }));
        return said.ok ? d.id : said.words;
      });
      await p.reload();
      await ready2();
      const got = await p.evaluate(async (want) => {
        const { core } = window;
        const raw = await new Promise((ok) => {
          const r = indexedDB.open(core.DRAFT_DB);
          r.onsuccess = () => {
            const q = r.result.transaction('pictures').objectStore('pictures').getAll();
            q.onsuccess = () => (r.result.close(), ok(q.result.map((v) => v instanceof Blob)));
          };
        });
        const picture = (await core.store.read(want)).value?.picture;
        return { raw, text: picture && (await picture.text()), type: picture?.type };
      }, id);
      check('WebKit’s ordinary window keeps the picture as a Blob', got.raw.join() === 'true' && got.text === 'abc' && got.type === 'image/webp', JSON.stringify(got));
      await own.close();
      rmSync(dir, { recursive: true, force: true });
    }

    // ---- the save, cut after each call in turn, the page reloaded, and pressed again
    const press = (id) => page.evaluate(async ([want, w, ada, key, pin, rows]) => {
      const { core } = window;
      let d, picture;
      if (want) ({ draft: d, picture } = (await core.store.read(want)).value);
      else {
        const c = window.canvas(640, 480);
        c.getContext('2d').fillRect(0, 0, 640, 480);
        const pic = await core.readyPicture(await window.picture(c, 'image/png'));
        picture = pic.blob;
        d = core.newDraft({ name: 'Coast', picture: pic, world: { id: w, name: 'Sikelia', private: false } });
        for (let i = 0; i < 8; i++) d = core.addPin(d, { id: ada, type: 'character', name: 'Ada' }, i * 20, 7).draft;
        d = core.typeSketches(core.addSketch(d, 'Old mill', 9, 9).draft, 'location');
        d = core.addZone(d, 'polygon', [[1, 1], [90, 1], [90, 90]], { name: 'Reach' }).draft;
        d = core.addZone(d, 'line', [[1, 1], [9, 1]]).draft;
        await core.store.create(d, picture);
      }
      const r = await core.saveDraft(d, picture, { client: core.client(key, pin), store: core.store, batchRows: rows });
      return { id: d.id, ok: r.ok, why: r.why, words: r.words, items: core.saveItems(d, `https://media.onlyworlds.com/${core.pictureKey(w, d.id, picture.type)}`), key: core.pictureKey(w, d.id, picture.type), size: picture.size, left: (await core.store.list()).value.length };
    }, [id, W, ADA, KEY, PIN, ROWS]);
    const wrong = (r) => {
      const held = ['map', 'zone', 'location', 'pin', 'marker'].flatMap((t) => keel.rows(W, t));
      if (keel.rows(W, 'map').length !== 1) return `${keel.rows(W, 'map').length} maps`;
      if (held.length !== r.items.length) return `${held.length} rows for ${r.items.length}`;
      for (const i of r.items) {
        const row = held.find((h) => h.id === i.element.id);
        if (!row || Object.entries(i.element).some(([k, v]) => row[k] !== v)) return `${i.type} ${i.element.id} is not as drawn`;
      }
      if (keel.media.size !== 1 || keel.media.get(r.key)?.bytes !== r.size) return `the picture: ${[...keel.media.entries()].map(([k, m]) => `${k} ${m.bytes}`)} for ${r.key} ${r.size}`;
      return r.left === 0 ? '' : 'the draft is still on the computer';
    };
    for (const how of ['lose', 'drop']) {
      const bad = [];
      const cutAt = [];
      let k = 1;
      for (; k < 40; k++) {
        fresh();
        let n = 0;
        let cut = null;
        keel.fault({ on: (r) => r.m !== 'OPTIONS' && ++n === k && !!(cut = `${r.m} ${r.path}`), then: how });
        const first = await press(null);
        if (!cut) {
          const w = first.ok ? wrong(first) : first.words;
          check(`a save left alone ends in one map, every row once (${how})`, !w, w);
          break;
        }
        cutAt.push(cut);
        if (process.env.SHOW) console.log(`       ${which} ${how} ${k} at ${Date.now() - from} ms`);
        if (first.ok || first.why !== 'lost') bad.push(`${cut}: ${first.ok ? 'said saved' : first.words}`);
        await page.reload();
        await page.waitForFunction(() => !!window.core);
        const again = await press(first.id);
        const w = again.ok ? wrong(again) : again.words;
        if (w) bad.push(`${cut}: ${w}`);
      }
      check(`the save cut at each of its ${cutAt.length} calls (${how === 'lose' ? 'the answer lost' : 'the call lost'}), the page reloaded and pressed again, ends in one map with every row once`, bad.length === 0 && ['/media/ticket', '/v1/upload', '/bulk/', '/map/', '/pin/', '/marker/'].every((p) => cutAt.some((c) => c.includes(p.replace(/\/$/, '')))) && cutAt.filter((c) => c.includes('/bulk')).length === 2, bad.join(' | ') || cutAt.join(', '));
    }
    // ---- the map deleted by somebody between two presses
    fresh();
    keel.fault({ on: (r) => r.path === '/bulk/', then: 'lose' });
    const cutOff = await press(null);
    keel.deleteDirect(W, 'map', cutOff.id);
    await page.reload();
    await page.waitForFunction(() => !!window.core);
    const back2 = await press(cutOff.id);
    const lost = back2.ok ? wrong(back2) : back2.words;
    check('the map deleted between two presses comes back with everything on it', !cutOff.ok && !lost, lost);

    check('no error on the page, the page’s own policy included', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.close();
    console.log(`  ${which}: ${Math.round((Date.now() - from) / 1000)} s`);
  }
}

/** A Firefox that resists fingerprinting hands a page noise for the pixels it drew: said, and never kept as a map. */
async function colours(site) {
  for (const resists of [false, true]) {
    const browser = await firefox.launch({ firefoxUserPrefs: { 'privacy.resistFingerprinting': resists } });
    try {
      const page = await (await browser.newContext()).newPage();
      await page.goto(`${site.url}/`);
      await page.waitForFunction(() => !!window.core);
      const said = await page.evaluate(async () => {
        const c = window.canvas(300, 200);
        c.getContext('2d').fillRect(0, 0, 300, 200);
        const drawn = await window.picture(c, 'image/png');
        return window.core.readyPicture(drawn).then((r) => `${r.width} × ${r.height}`, (e) => `${e.why}: ${e.message}`);
      });
      checks++;
      const ok = resists ? /^colours: .*protection against fingerprinting/.test(said) : said === '300 × 200';
      const label = resists ? 'firefox, resisting fingerprinting: the picture is refused, the reason said' : 'firefox as it comes: the picture is made ready';
      if (process.env.SHOW || !ok) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}: ${said}`);
      if (!ok) fails.push(label);
    } finally {
      await browser.close();
    }
  }
}

const site = await serve(OUT, PORT);
const watchdog = setTimeout(() => {
  console.error('picture-b-core: watchdog, 420 s');
  process.exit(2);
}, 420_000);
try {
  for (const which of process.argv[2] ? [process.argv[2]] : ['chromium', 'webkit', 'firefox']) await (which === 'firefox' ? colours(site) : walk(which, site));
} catch (e) {
  fails.push(`the walk ran to its end: ${String(e?.stack ?? e).slice(0, 600)}`);
} finally {
  clearTimeout(watchdog);
  await site.close();
}
console.log(`picture-b-core: ${checks - fails.length} of ${checks} checks passed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
