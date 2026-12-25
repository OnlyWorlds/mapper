import '@onlyworlds/sdk/waymark.css';
import './style.css';
import { isSignInCallback, startSignInCallback, sweepStaleRecord } from './auth/signin';
import { App } from './app';
import { alwaysDark } from './host/dark';
import { watchHands } from './host/hands';
import { findHost } from './host/host';
import { keepOnPageAlone } from './ui/said';
import { guardSecondHalves } from './ui/second-half';

// Held by an app that hands it a folder's world, the page is dark as the app is, has no sign-in and leaves
// nothing in the browser.
const host = findHost(window);
if (host) {
  alwaysDark(document.styleSheets);
  keepOnPageAlone();
  watchHands();
}

// The callback's code leaves the address before any other request to OnlyWorlds, and the first route
// waits for its outcome; on any other load, a round trip nobody came back from is dropped.
const callback = !host && isSignInCallback() ? startSignInCallback() : null;
if (!host && !callback) sweepStaleRecord();

guardSecondHalves();

const root = document.getElementById('app')!;
const app = new App(root, host);

// The page is done with the token when it leaves; a page back from the back/forward cache held a
// token it revoked, so it signs out.
window.addEventListener('pagehide', () => app.pageHidden());
window.addEventListener('pageshow', (e) => app.pageShown(e.persisted));

// A read-only window for the walks: copies of what the page holds, never a way to change it, and
// nothing kept once a map is left (the scene is read through the open map).
const pinPoint = (id: string) => app.map?.screenPoint(id) ?? null;
Object.defineProperty(window, '__mapper', {
  value: Object.freeze({
    get scene() {
      const s = app.map?.scene;
      return s ? { counts: { ...s.counts }, complete: s.complete, frame: { ...s.frame }, out: s.out ? structuredClone(s.out) : null, items: s.items.length, ms: s.ms, kinds: s.items.reduce<Record<string, number>>((a, i) => ((a[i.kind] = (a[i.kind] ?? 0) + 1), a), {}) } : null;
    },
    /** How many scenes the open map was handed: a camera move must not add one. */
    get derives() {
      return app.map?.sceneCount ?? 0;
    },
    get selection() {
      return app.map ? [...app.map.selection] : [];
    },
    get marked() {
      return app.map ? [...app.map.marked] : [];
    },
    get peek() {
      return app.map?.peek ?? false;
    },
    get camera() {
      const c = app.map?.camera;
      return c ? { ...c } : null;
    },
    get linesShown() {
      return app.map?.linesShown ?? null;
    },
    get restored() {
      return app.map?.restored ?? 0;
    },
    get labels() {
      return app.map?.shownLabels().map((l) => ({ text: l.text, rect: [...l.rect] })) ?? [];
    },
    get writes() {
      return app.writer.log.map((w) => ({ ...w }));
    },
    /** A point on screen for an item, for a walk to hover or press. */
    screenOf(id: string) {
      return pinPoint(id);
    },
    /** A Pin item as the 3D view draws it now: where, how wide, an icon or a dot. */
    drawn3d(id: string) {
      return app.map?.drawn3d(id) ?? null;
    },
    /** The 3D view's frame time over this many frames, each waited for, and the renderer that drew them. */
    bench3d(frames: number) {
      return app.map?.bench3d(frames) ?? null;
    },
    /** A point in the open Map's frame on screen, in whichever view is drawn. */
    pointOf(x: number, y: number, z: number) {
      return app.map?.pointOnScreen(x, y, z) ?? null;
    },
    pins() {
      const s = app.map?.scene;
      return s ? s.items.flatMap((i) => (i.kind === 'pin' ? [{ id: i.id, element: i.element, style: i.style, x: i.x, y: i.y, z: i.z, opens: [...(i.opens ?? [])] }] : [])) : [];
    },
    /** The open Map's link lines: their two elements, their links, the phrase a board draws. */
    lines() {
      const s = app.map?.scene;
      return s ? s.items.flatMap((i) => (i.kind === 'line' ? [{ a: i.a, b: i.b, edges: i.edges.map((e) => ({ ...e })), phrase: i.phrase ? { ...i.phrase } : null }] : [])) : [];
    },
    /** The open Map's Zone items: their element, shape, tone and words, and their outline's first two points. */
    zones() {
      const s = app.map?.scene;
      return s ? s.items.flatMap((i) => (i.kind === 'zone' ? [{ id: i.id, element: i.element, shape: i.shape, tone: i.tone ?? null, said: i.said ?? null, span: i.span ? { ...i.span } : null, points: i.points.slice(0, 2).map((p) => [...p]) }] : [])) : [];
    },
    /** One region or line as it is drawn: its whole outline, its name and the look it was given. */
    outline(element: string) {
      const i = app.map?.scene?.items.find((x) => x.kind === 'zone' && x.element === element);
      return i?.kind === 'zone' ? { shape: i.shape, points: i.points.map((p) => [...p]), name: i.name ?? null, colour: i.colour ?? null, opacity: i.opacity ?? null } : null;
    },
    /** The names of regions and lines standing on the map now. */
    get zoneNames() {
      return app.map?.zoneNames.map((n) => ({ anchor: n.anchor, text: n.text, x: n.x, y: n.y, rect: [...n.rect] })) ?? [];
    },
    /** The tool in hand: drawing, naming or shaping, its points, the one chosen, the place lit. */
    get tool() {
      return app.map?.tool?.walk ?? null;
    },
    /** The line of time under the map: its date, its marks and dots, whether it plays and what is lit. */
    get time() {
      return app.map?.walkTime ?? null;
    },
    /** The open Map's picture items: where each sits in the Map's frame. */
    pictures() {
      const s = app.map?.scene;
      return s ? s.items.flatMap((i) => (i.kind === 'picture' ? [{ id: i.id, rect: [...i.rect] }] : [])) : [];
    },
    /** The 3D view: off, loading, on or failed, and how many surfaces (WebGL contexts) the open map made. */
    get view3d() {
      return app.map ? { state: app.map.state3d, made: app.map.surfacesMade, canvases: document.querySelectorAll('canvas.surface-3d').length, ...app.map.walk3d() } : null;
    },
    /** The open map's board, for a walk: whether it is on, the Pins being saved, Undo's words, the last word. Never the key or the PIN. */
    get board() {
      return app.boardState();
    },
    /** The points that have not filled yet, in the moment after a save. */
    get hollow() {
      return app.map?.hollowNow ?? [];
    },
    /** The open map that is only on this computer: what is drawn on it and how it is kept. */
    get draft() {
      return app.draftState();
    },
    /** A folder an app handed over: of Maps, Pins, Zones and Markers, how many its reader served and how many the page holds. */
    get folder() {
      return app.folderState();
    },
    /** Signed in or not: a yes or no, never the token. */
    get signedIn() {
      return app.signedIn;
    },
    /** The 3D layout's last press: how it drew, its times, its points (rounded, in the answer's own frame), what it did not place. */
    get links3d() {
      return app.links3d ? structuredClone(app.links3d) : null;
    },
    /** The floor as drawn beside the groups: what the method does not place (the answer's own points are `links3d.xyz`). */
    get floor3d() {
      return app.floor3d ? structuredClone(app.floor3d) : null;
    },
  }),
});

if (host) app.follow();
else void app.start(callback);
