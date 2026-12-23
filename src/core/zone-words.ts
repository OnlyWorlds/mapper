// What the page says about regions and lines. A person sees "region", "line" and "point"; the standard's
// own names for the rows under them stay out of it.
import type { Shape } from './outline';
import { plural } from './words';

/** What an act did to a region or a line. */
export type ZoneWhat = 'drawing' | 'outline' | 'name' | 'kind' | 'colour' | 'opacity' | 'deleting';

export const DRAW = 'Draw';
export const DRAW_ROWS: readonly { shape: Shape; name: string; hint: string | null }[] = [
  { shape: 'polygon', name: 'A region', hint: null },
  { shape: 'line', name: 'A line', hint: 'a road, a river, a border' },
];
export const NAMES_TOGGLE = 'Region names';
/** The press on a region's or a line's card that shows its points. */
export const MOVE_POINTS = 'Move its points';
/** On a phone, where nothing is drawn or changed: said on the card of someone who could at a computer. */
export const AT_A_COMPUTER = 'Its name, look and outline can be changed at a computer.';

export const nounOf = (shape: Shape): string => (shape === 'line' ? 'line' : 'region');
/** A region or a line, as the head of its card and its row in the List. */
export const shapeName = (shape: Shape): string => (shape === 'line' ? 'Line' : 'Region');
export const NO_ZONE_NAME = { polygon: 'A region with no name', line: 'A line with no name' } as const;

// ---- while drawing

export const PLACE_LINE = 'Press to place points, or hold and draw.';
export const CLOSE_LINE = 'Press the first point to finish.';
export const LINE_END_LINE = 'Press Finish at the end of the line.';
export const SHAPING_LINE = 'Drag a point to move it, or a small one to add a point.';
/** Said in its place once a key is used. */
export const SHAPING_KEYS_LINE = '[ and ] choose a point, the arrows move it, Delete removes it, Enter is Done.';
export const TOO_SMALL_LINE = 'Zoom in to draw this small.';
export const NOT_SAVED_YET = 'not saved yet';

/** The one line over the map while drawing: what to do now. */
export function drawingLine(shape: Shape, mayFinish: boolean): string {
  if (!mayFinish) return PLACE_LINE;
  return shape === 'line' ? LINE_END_LINE : CLOSE_LINE;
}

/** Said the first time a point lands on another region's point. */
export function snapLine(name: string | null): string {
  return `This lands on a point of ${name ?? 'another region'}. Hold Alt to let it go free.`;
}

export function namingLine(shape: Shape): string {
  return `Name the ${nounOf(shape)} to add it to the map.`;
}

/** Dropping what could be finished asks once. */
export function discardAsk(shape: Shape, points: number): string {
  return `Discard this ${nounOf(shape)} and its ${plural(points, 'point')}?`;
}

/** A sign-in ended with this under way, or not all sent: said with the words that say so. */
export function lostWords(what: 'drawing' | 'outline', shape: Shape, name: string | null, part = false): string {
  const end = part ? 'saved only in part' : 'not saved';
  return what === 'drawing' ? `The ${nounOf(shape)} you were drawing was ${end}.` : `Your changes to the outline${name ? ` of ${name}` : ''} were ${end}.`;
}

/** Leaving the map with a drawing or a changed outline not yet saved. */
export function unsavedDrawingWords(d: { shape: Shape; what: 'drawing' | 'outline' }, act: 'leave' | 'sign out' = 'leave'): string {
  return d.what === 'drawing'
    ? `The ${nounOf(d.shape)} you are drawing is not saved: it goes when you ${act}.`
    : `Your changes to the outline are not saved: they go when you ${act}.`;
}

// ---- deleting

/** The read the question rests on did not come. */
export const NOT_COUNTED_LINE = 'Could not count its points, so nothing was deleted. Check your connection and try again.';

/** The question before a delete: how many points go, and where the region stays. */
export function deleteAsk(name: string, shape: Shape, points: number, otherMaps: number): string {
  const p = plural(points, 'point');
  if (!otherMaps) return `Delete ${name} and its ${p}?`;
  return `Delete ${name} from this map, with its ${p} here? The ${nounOf(shape)} stays on ${otherMaps === 1 ? 'its other map' : `its ${otherMaps} other maps`}.`;
}

// ---- undo and redo

const DOING: Record<ZoneWhat, (name: string) => string> = {
  drawing: (n) => `drawing ${n}`,
  outline: (n) => `changing the outline of ${n}`,
  name: (n) => `renaming ${n}`,
  kind: (n) => `changing the kind of ${n}`,
  colour: (n) => `changing the colour of ${n}`,
  opacity: (n) => `changing the opacity of ${n}`,
  deleting: (n) => `deleting ${n}`,
};

export function zoneUndoWords(what: ZoneWhat, name: string, act: 'Undo' | 'Redo'): string {
  return `${act} ${DOING[what](name)}`;
}

// ---- saving, and what stopped it

/** Acts of more writes than this say how far they are. */
export const PROGRESS_FROM = 20;

export function savingWords(deletes: boolean, what: ZoneWhat, shape: Shape, done: number, total: number): string {
  const head = deletes ? `Deleting the ${nounOf(shape)}` : what === 'outline' ? 'Saving the outline' : `Saving the ${nounOf(shape)}`;
  return `${head}, ${done} of ${total}`;
}

/** No answer came: what was sent may have landed, and Try again finds out before it sends anything. */
export function couldNotWords(deletes: boolean, shape: Shape): string {
  return `Could not ${deletes ? 'delete' : 'save'} the ${nounOf(shape)}. Check your connection and try again.`;
}

/** A region changed by someone while a change to it was half written. */
export function halfWayWords(name: string, part: string | null): string {
  return `Someone changed ${name} while your change was being saved, so the rest was not sent. It is shown as it is now.${part ? ` ${part}` : ''}`;
}

/** A change stopped half way by a refusal: the reason first, then what is in the world. */
export function partlyWords(why: string, part: string | null): string {
  return part ? `${why} ${part}` : why;
}

export function zoneGoneWords(name: string): string {
  return `${name} is no longer in the world. Someone deleted it somewhere else.`;
}

export function zoneMapGoneWords(name: string): string {
  return `${name} was not saved: this map is no longer in the world. Go back to the world’s maps.`;
}

export function zoneBackAlreadyWords(name: string): string {
  return `${name} is in the world already: someone put it back first. It is shown as it is now.`;
}

/** Every row landed, and the read that shows them did not come. */
export function savedUnreadWords(shape: Shape): string {
  return `The ${nounOf(shape)} is saved, and could not be read back. Check your connection and try again.`;
}
