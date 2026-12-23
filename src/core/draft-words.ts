// What the page says about a map that is only on this computer: the bar, the save's steps and where they
// stand, giving up, the home's list. A person sees "region", "line" and an element "on the map"; the
// standard's own names for the rows under them stay out of it.
import { ELEMENT_LABELS } from '@onlyworlds/sdk';
import type { Draft, DraftSummary } from './draft';
import { isMapRow, saveCounts } from './draft-save';
import { plural } from './words';

export const NEW_FROM_PICTURE = 'New map from a picture';
/** The first row of a world's New map. */
export const FROM_PICTURE = 'From a picture';
export const FROM_PICTURE_HINT = 'Your own map or drawing. It stays on this computer until you save it.';
export const MAP_OF_LOCATION = 'Make a Map of this Location';
/** On a phone, where a new map would start. */
export const MADE_AT_A_COMPUTER = 'A new map from a picture is made at a computer.';

// ---- the empty page

/** The one sentence, in three parts: the middle one looks like the press it is. */
export const DROP_PARTS = ['Drop a picture here, press to ', 'choose one', ', or paste it.'] as const;
export const DROP_STAYS_LINE = 'It stays on this computer until you save it to a world.';
export const MAKING_READY = 'Making the picture ready.';
export const NO_FILE_LINE = 'No picture came with that. Drop a PNG, JPEG, WebP or AVIF file.';

/** What a map is called at first: its file's name without the ending. */
export function nameOfFile(file: string): string {
  const base = file.trim();
  return base.replace(/\.[^.\s]{1,5}$/, '').trim() || base.replace(/^\.+/, '').trim() || 'New map';
}

// ---- the bar

const nameOr = (world: string | null | undefined): string => world || 'your world';

export const ONLY_HERE = 'Only on this computer';
/** What is on it, sketch elements counted with the rest. */
export function onItWords(d: Pick<Draft, 'pins' | 'sketches' | 'zones'>): string {
  const lines = d.zones.filter((z) => z.shape === 'line').length;
  const regions = d.zones.length - lines;
  const parts = [d.pins.length + d.sketches.length ? plural(d.pins.length + d.sketches.length, 'element') : '', regions ? plural(regions, 'region') : '', lines ? plural(lines, 'line') : ''].filter(Boolean);
  return parts.join(' · ') || 'Nothing on it yet';
}
export const SAVE_TO_WORLD = 'Save to my world';
export const MAP_NAME_LABEL = 'The map’s name';
const rowsSent = (d: Draft): boolean => Object.values(d.save?.sent ?? {}).some((s) => isMapRow(s.type));
/** In the bar: where the map is, before it is whole in its world. */
export const barWords = (d: Draft): string => (rowsSent(d) ? `Half saved in ${nameOr(d.world?.name)}` : ONLY_HERE);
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

/** Whether anything of the map can be in its world, and said so: after a stop nobody has to guess. */
export function standsWords(d: Draft): string {
  const world = shortly(d);
  if (d.save?.done) return `The map is saved in ${world}.`;
  if (rowsSent(d)) return `Part of this map may be in ${world} already. Save finishes it; Give up takes it out.`;
  if (d.save?.picture.sent) return `Only the picture was sent. Nothing of the map is in ${world} yet.`;
  return `Nothing of this map is in ${world} yet.`;
}

export const SIGN_IN_TO_SAVE = 'Sign in to save this map in a world you own or build. It stays on this computer meanwhile.';
export const NOT_YOURS = (world: string | null): string => `This map belongs to ${world ? `the world ${world}` : 'a world'} that you cannot save in now. Sign in as its owner or a co-builder, or use its key.`;
export const CHOOSE_WORLD_LINE = 'Choose a world.';
export const NAME_WORLD_LINE = 'Name the new world.';
export const NO_WORLDS_LINE = 'You own or build no world yet: name a new one.';
/** An account's first world: the PIN it needs before it can be made. */
export const FIRST_PIN_LABEL = 'A new PIN for your OnlyWorlds account, 4 digits';
export const FIRST_PIN_HINT = 'Your account has no PIN yet. OnlyWorlds asks for it before anything is saved in your worlds, so keep it.';
export const FIRST_PIN_LINE = 'Type 4 digits, from 1000 to 9999.';
export const WORLD_LOST_LINE = 'OnlyWorlds did not answer, so it is not known whether the world was made. Press Save again: it is looked for first.';
export const TYPES_HEAD = 'What the new elements are';

export const GIVE_UP = 'Give up';
/** Beside Give up, before it is pressed. */
export function giveUpWords(d: Draft): string {
  const world = shortly(d);
  return `Give up takes the map, its regions and lines and its picture out of ${world}. New elements that were made stay there. The map stays on this computer.`;
}
/** Once it is given up; `stays`: the core's own words for what is still there. */
export function gaveUpWords(d: Draft, stays: string | null): string {
  return [`Nothing of this map is in ${shortly(d)} now. It is still on this computer.`, stays].filter(Boolean).join(' ');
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

// ---- leaving

/** What leaving the page would do to the map on it: null when nothing is lost. */
export function draftLeaveWords(p: { drawing: string | null; kept: boolean; saving: boolean }): string | null {
  const out = [
    p.drawing,
    p.saving ? 'The map is still being saved. That goes on only while this tab is open.' : null,
    p.kept ? null : 'This map is not kept on this computer: it goes when you leave this page.',
  ].filter(Boolean);
  return out.length ? out.join(' ') : null;
}

// ---- the home's list

export const ON_THIS_COMPUTER = 'On this computer';
export const DELETE_HERE = 'Delete from this computer';
export const NOT_LISTED_LINE = 'Could not read the maps on this computer.';
export const NOT_HERE_LINE = 'This map is not on this computer. It may have been deleted here, or saved to its world.';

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
export function ofWorldWords(s: Pick<DraftSummary, 'world' | 'saved' | 'halfSaved'>): string | null {
  if (!s.world) return null;
  const world = s.world.name || 'a world of yours';
  if (s.saved) return `Saved in ${world}.`;
  if (s.halfSaved) return `Half saved in ${world}. Open it to finish.`;
  return `For ${world}`;
}

/** The one question before a map is deleted here. */
export function deleteHereAsk(s: Pick<DraftSummary, 'name' | 'world' | 'saved' | 'halfSaved'>): string {
  const world = s.world?.name || 'its world';
  const name = s.name || 'A map with no name';
  if (s.saved) return `Delete this copy of “${name}”? The map in ${world} stays.`;
  const ask = `Delete “${name}” from this computer?`;
  if (s.halfSaved) return `${ask} What was saved of it in ${world} stays there. To take that out, open the map and press Give up first.`;
  return `${ask} It is in no world, so it cannot be brought back.`;
}
