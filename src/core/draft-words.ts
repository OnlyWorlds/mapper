// What the page says about a map that is only in this browser: the bar, the save's steps and where they
// stand, giving up, the home's list. A person sees "region", "line" and an element "on the map"; the
// standard's own names for the rows under them stay out of it.
import { ELEMENT_LABELS } from '@onlyworlds/sdk';
import type { Draft, DraftSummary } from './draft';
import { rowsMayBeThere, saveCounts } from './draft-save';
import { plural } from './words';

export const NEW_FROM_PICTURE = 'New map from a picture';
/** The first row of a world's New map. */
export const FROM_PICTURE = 'From a picture';
export const FROM_PICTURE_HINT = 'Your own map or drawing. It stays in this browser until you save it.';
export const MAP_OF_LOCATION = 'Make a Map of this Location';
/** On a phone: at the foot of the home, and at the empty page's address. */
export const LOOK_HERE_LINE = 'You can look at your worlds’ maps here. A new one from a picture is made at a computer.';
/** On a phone, beside the other way to make a map, and on a Location's card. */
export const MADE_AT_A_COMPUTER = 'A map from a picture is made at a computer.';

/** Of several pictures let fall at once, and of one let fall on a map that is open. */
export const FIRST_PICTURE_LINE = 'Only the first picture was used: a map has one.';
/** Beside "Only in this browser", for the first map made here: how long a browser keeps it. Safari's own limit is said in Safari alone. */
export function forgetsWords(ua: string): string {
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|EdgiOS\/|Edg\/|OPR\/|OPiOS\/|Android/.test(ua);
  return `${safari ? 'Safari forgets this map after seven days without a visit here, a private window when you close it.' : 'A private window forgets this map when you close it.'} Save to my world keeps it.`;
}
export const HAS_PICTURE_LINE = 'This map has its picture. To use another, start a new map.';

// ---- the empty page

/** The one sentence, in three parts: the middle one looks like the press it is. */
export const DROP_PARTS = ['Drop a picture here, press to ', 'choose one', ', or paste it.'] as const;
export const DROP_STAYS_LINE = 'It stays in this browser until you save it to a world.';
export const MAKING_READY = 'Making the picture ready.';
export const NO_FILE_LINE = 'No picture came with that. Drop a PNG, JPEG, WebP or AVIF file.';

/** What a map is called at first: its file's name without the ending. */
export function nameOfFile(file: string): string {
  const base = file.trim();
  return base.replace(/\.[^.\s]{1,5}$/, '').trim() || base.replace(/^\.+/, '').trim() || 'New map';
}

// ---- the bar

const nameOr = (world: string | null | undefined): string => world || 'your world';

export const ONLY_HERE = 'Only in this browser';
/** Where the browser keeps nothing: no sentence says that it does. */
export const ONLY_IN_TAB = 'Only in this tab';
export const TAB_LINE = 'This map is only in this tab: it goes when the tab is closed.';
/** What is on it, sketch elements counted with the rest. */
export function onItWords(d: Pick<Draft, 'pins' | 'sketches' | 'zones'>): string {
  const lines = d.zones.filter((z) => z.shape === 'line').length;
  const regions = d.zones.length - lines;
  const parts = [d.pins.length + d.sketches.length ? plural(d.pins.length + d.sketches.length, 'element') : '', regions ? plural(regions, 'region') : '', lines ? plural(lines, 'line') : ''].filter(Boolean);
  return parts.join(' · ') || 'Nothing on it yet';
}
export const SAVE_TO_WORLD = 'Save to my world';
export const MAP_NAME_LABEL = 'The map’s name';
/** In the bar: where the map is, before it is whole in its world. */
export const barWords = (d: Draft, tab = false): string => (rowsMayBeThere(d) ? `Half saved in ${nameOr(d.world?.name)}` : tab ? ONLY_IN_TAB : ONLY_HERE);
/** Rows of the map somebody else has changed in the world, which the save left so. */
export const leftAsTheyAre = (n: number, world: string | null): string => `${n === 1 ? 'One thing on this map was' : `${n.toLocaleString('en-US')} things on this map were`} changed in ${nameOr(world)} meanwhile, and ${n === 1 ? 'is' : 'are'} left as ${n === 1 ? 'it is' : 'they are'} there.`;
/** A placed element of a private world, whose name is never kept on the computer. */
export const signInToName = (type: string): string => `${type}: sign in to read its name`;
export const SIGN_IN_FOR_LIST = 'This world is private. Sign in, or open it with its key, to place more of its elements.';
export const savedInWords = (world: string | null): string => `Saved in ${nameOr(world)}`;
export const OPEN_AGAIN = 'Open it again';
/** An empty map: what to do first, with a world's elements beside it, and with none. */
export const EMPTY_ALONE_LINE = 'Press the map twice to name what stands there, or press Draw for a region or a line.';
/** On a sketch element's card. */
export const TYPE_AT_SAVE_LINE = 'Sketch element. You choose what it is when you save the map.';

// ---- the save

/** A type as it is said of so many: "Location", "Locations". */
function typeSaid(type: string, n: number): string {
  if (!type) return n === 1 ? 'element' : 'elements';
  const one = type.charAt(0).toUpperCase() + type.slice(1);
  return n === 1 ? one : (ELEMENT_LABELS as Record<string, string>)[type] ?? one;
}

/** Said before the save: what it will write, and where. Each thing is counted once, and what there is none of is left out. */
export function willWriteWords(d: Draft): string {
  const c = saveCounts(d);
  const parts: string[] = [];
  let there = c.pins;
  for (const [t, n] of c.made) {
    parts.push(`${n.toLocaleString('en-US')} new ${typeSaid(t, n)}`);
    there -= n;
  }
  if (c.regions) parts.push(plural(c.regions, 'region'));
  if (c.roads) parts.push(plural(c.roads, 'line'));
  if (there) parts.push(`${plural(there, 'element')} the world already has`);
  const last = parts.pop();
  const what = last ? `, with ${parts.length ? `${parts.join(', ')} and ` : ''}${last}` : '';
  return `Save puts this Map into ${nameOr(d.world?.name)}${what}.`;
}

/** A long name is said once, in the sentence above these; here it is "the world". */
const shortly = (d: Draft): string => ((d.world?.name ?? '').length > 32 ? 'the world' : nameOr(d.world?.name));

/** What is known of the map in its world, after a stop. What cannot be known is not denied. `way`: Save and Give up stand under it. */
export function standsWords(d: Draft, way = true): string {
  const world = shortly(d);
  if (d.save?.done) return `The map is saved in ${world}.`;
  if (rowsMayBeThere(d)) return `Part of this map may be in ${world} already.${way ? ' Save finishes it; Give up takes it out.' : ''}`;
  if (d.save?.picture.sent) return `Not saved yet: only the picture is known to have been sent to ${world}.`;
  return `Nothing of this map is known to be in ${world}.`;
}

export const SIGN_IN_TO_SAVE = 'Sign in to save this map in a world you own or build. It stays in this browser meanwhile.';
/** Where the browser keeps nothing, signing in loses the map: the key stands first, and says so. */
export const TAB_KEY_LINE = 'This map is only in this tab. A world key saves it from here.';
export const USE_THIS_KEY = 'Use this key';
/** Under the key's field there: whoever has no key yet makes one without leaving the page, and it has to be one that writes. In three parts, the middle one a link that opens a tab of its own. */
export const TAB_KEY_HINT = ['You need a write key (ow_w_) of a world you own or build. ', 'Make one in a new tab', ', then come back here. Saving also asks for your PIN.'] as const;
export const KEYS_PAGE = 'https://www.onlyworlds.com/account/';
export const SIGN_IN_INSTEAD = 'Sign in instead.';
export const SIGN_IN_LOSES = 'That leaves this page, and this map is lost.';
export const NOT_YOURS = (world: string | null): string => `This map belongs to ${world ? `${world}, and you can’t save there now` : 'a world you can’t save in now'}. Sign in as its owner or a co-builder, or use its key.`;
export const CHOOSE_WORLD_LINE = 'Choose a world.';
export const NAME_WORLD_LINE = 'Name the new world.';
export const NO_WORLDS_LINE = 'You own or build no world yet: name a new one.';
/** An account's first world: the PIN it needs before it can be made. */
export const FIRST_PIN_LABEL = 'A new PIN for your OnlyWorlds account, 4 digits';
export const FIRST_PIN_HINT = 'Your account has no PIN yet. OnlyWorlds asks for it before anything is saved in your worlds, so keep it.';
export const FIRST_PIN_LINE = 'Type 4 digits, from 1000 to 9999.';
export const WORLD_LOST_LINE = 'OnlyWorlds did not answer, so it is not known whether the world was made. Press Save again: it is looked for first.';
export const mayBeMade = (names: readonly string[]): string | null => (names.length ? `${names.length === 1 ? 'A world' : 'Worlds'} called ${names.join(' and ')} may have been made too.` : null);
export const OTHER_PIN_LINE = 'Your account has another PIN than the one you typed here. Type that one.';
export const TYPES_HEAD = 'What the new elements are';

export const GIVE_UP = 'Give up';
/** Beside Give up, before it is pressed. */
export function giveUpWords(d: Draft, tab = false): string {
  const world = shortly(d);
  return `Give up takes the map, its regions and lines and its picture out of ${world}. New elements that were made stay there. The map stays in this ${tab ? 'tab' : 'browser'}.`;
}
/** Once it is given up; `stays`: the core's own words for what is still there. */
export function gaveUpWords(d: Draft, stays: string | null, tab = false): string {
  return [`Nothing of this map is in ${shortly(d)} now. It is still in this ${tab ? 'tab' : 'browser'}.`, stays].filter(Boolean).join(' ');
}

/** The step a save is at, and how far. `at` is the runner's (work/save-draft.ts). */
export function stepWords(s: { at: 'picture' | 'rows' | 'reading' | 'putting right' | 'taking out'; done: number; of: number }): string {
  const far = `${s.done.toLocaleString('en-US')} of ${s.of.toLocaleString('en-US')}`;
  switch (s.at) {
    case 'picture':
      return s.done ? 'Step 1 of 3: the picture is there.' : 'Step 1 of 3: sending the picture.';
    case 'rows':
      return `Step 2 of 3: sending the map, ${far}.`;
    case 'reading':
      return 'Step 3 of 3: reading the map back.';
    case 'putting right':
      return `Step 3 of 3: putting right what differs, ${far}.`;
    case 'taking out':
      return `Taking the map out, ${far}.`;
  }
}

// ---- another tab has changed the map

/** In the bar, and where the page is left: said while an act made here is in no other tab. */
export const LAST_CHANGE_LINE = 'Your last change here is not kept.';

/** Before the map is read again as the other tab has it: what of this tab goes. Null: nothing does. */
export function reopenAsk(p: { drawing: string | null; lost: readonly string[]; typed: boolean }): string | null {
  const more = p.lost.length - 3;
  const said = [...p.lost.slice(0, 3), ...(more > 0 ? [`${more} more`] : []), ...(p.typed ? ['what you were typing'] : [])];
  const list = said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0];
  const parts = [p.drawing, list ? `The other tab does not have what you did here: ${list}.` : null].filter(Boolean);
  return parts.length ? `${parts.join(' ')} Opening the map again drops it.` : null;
}

// ---- letting a world go

export const LET_GO = 'Let go of this world';
/** The world by its name, or, where that is not known or was said just above and is long, "this world". */
const thisWorld = (d: Draft): string => ((d.world?.name ?? '').length > 32 ? 'this world' : d.world?.name || 'this world');
/** Over the press. */
export const letGoHint = (d: Draft): string => `Can’t get back in? Let go of ${thisWorld(d)}, and the map can go to another world.`;
/** The one question before it: what they keep first, then what stays behind. An element is named while the page holds its name, else by its type; a private world's name is not written down here, so its element goes on under its type, and the question says so. */
export function letGoAsk(d: Draft, tab = false): string {
  const lead = d.pins.find((p) => p.element.name) ?? d.pins[0];
  const more = d.pins.length - 1;
  const who = lead && (lead.element.name || `The ${typeSaid(lead.element.type, 1)}`);
  return [
    `Let go of ${d.world?.name || 'this world'}?`,
    `The map stays in this ${tab ? 'tab' : 'browser'} and can go to another world.`,
    rowsMayBeThere(d) || d.save?.picture.sent ? `What was already sent stays in ${thisWorld(d)} and can’t be taken out from here.` : null,
    !who ? null : more ? `${who} and ${plural(more, 'other')} become sketch elements${d.world?.private ? ', named by their types' : ''}.` : `${who} becomes a sketch element${d.world?.private && lead.element.name ? ', named by its type' : ''}.`,
  ].filter(Boolean).join(' ');
}

// ---- leaving

/** What leaving the page would do to the map on it: null when nothing is lost. */
export function draftLeaveWords(p: { drawing: string | null; kept: boolean; saving: boolean; behind?: boolean }): string | null {
  const out = [
    p.drawing,
    p.saving ? 'The map is still being saved. That goes on only while this tab is open.' : null,
    p.behind ? LAST_CHANGE_LINE : p.kept ? null : 'This map is only in this tab. If you leave this page now, it is lost.',
  ].filter(Boolean);
  return out.length ? out.join(' ') : null;
}

// ---- the home's list

export const IN_THIS_BROWSER = 'In this browser';
export const DELETE_HERE = 'Delete from this browser';
export const NOT_LISTED_LINE = 'Could not read the maps in this browser.';
export const NOT_HERE_LINE = 'This map is not in this browser. It may have been deleted here, or saved to its world.';

/** "Changed today at 14:05", or with its day. */
export function changedWords(at: number, now: number = Date.now()): string {
  const d = new Date(at);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === new Date(now).toDateString()) return `Changed today at ${time}`;
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][d.getMonth()];
  return `Changed ${d.getDate()} ${month}${d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`} at ${time}`;
}

/** On the card of a map that is whole in its world: to its map there, and to let the copy go. */
export const OPEN_THERE = 'Open it there';
export const DELETE_COPY = 'Delete this copy';

/** The world a listed map belongs to. A private one's name is never kept here: it is said only where the person is signed in. */
export function ofWorldWords(s: Pick<DraftSummary, 'world' | 'saved' | 'halfSaved' | 'begun'>): string | null {
  if (!s.world) return null;
  const world = s.world.name || 'a world of yours';
  if (s.saved) return `Saved in ${world}.`;
  if (s.halfSaved) return `Half saved in ${world}. Open it to finish.`;
  return s.begun ? 'Not saved yet.' : `For ${world}`;
}

/** The one question before a map is deleted here. */
export function deleteHereAsk(s: Pick<DraftSummary, 'name' | 'world' | 'saved' | 'halfSaved'>): string {
  const world = s.world?.name || 'its world';
  const name = s.name || 'A map with no name';
  if (s.saved) return `Delete this copy of “${name}”? The map in ${world} stays.`;
  const ask = `Delete “${name}” from this browser?`;
  if (s.halfSaved) return `${ask} What was saved of it in ${world} stays there. To take that out, open the map and press Give up first.`;
  return `${ask} It is in no world, so it cannot be brought back.`;
}
