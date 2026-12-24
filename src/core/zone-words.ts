// What the page says about regions and lines. A person sees "region", "line" and "point"; the standard's
// own names for the rows under them stay out of it.
import type { Shape } from './outline';
import { plural } from './words';

/** What an act did to a region or a line. */
export type ZoneWhat = 'drawing' | 'outline' | 'name' | 'kind' | 'colour' | 'opacity' | 'dates' | 'deleting';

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
export function lostWords(what: 'drawing' | 'outline', shape: Shape, name: string | null, how: 'not' | 'part' | 'unsure' = 'not'): string {
  // Sent, and never answered: the person is told to look before drawing it again.
  if (how === 'unsure') return what === 'drawing' ? `The ${nounOf(shape)} you were drawing was not confirmed: it may be in the world already.` : `Your changes to the outline${name ? ` of ${name}` : ''} were not confirmed: they may be in the world already.`;
  const end = how === 'part' ? 'saved only in part' : 'not saved';
  return what === 'drawing' ? `The ${nounOf(shape)} you were drawing was ${end}.` : `Your changes to the outline${name ? ` of ${name}` : ''} were ${end}.`;
}

/** Leaving the map with a drawing or a changed outline not yet saved. */
export function unsavedDrawingWords(d: { shape: Shape; what: 'drawing' | 'outline' }, act: 'leave' | 'sign out' = 'leave'): string {
  return d.what === 'drawing'
    ? `The ${nounOf(d.shape)} you are drawing is not saved. If you ${act} now, it is lost.`
    : `Your changes to the outline are not saved. If you ${act} now, they are lost.`;
}

/** Leaving the world with one that was sent, refused, and is kept for its map: it was let go of, so it goes by its name. */
export function keptGoesWords(d: { shape: Shape; what: 'drawing' | 'outline'; name?: string }, act: 'leave' | 'sign out' = 'leave'): string {
  return d.what === 'drawing'
    ? `The ${nounOf(d.shape)} you drew${d.name ? `, ${d.name},` : ''} is not saved. If you ${act} now, it is lost.`
    : `Your changes to the outline${d.name ? ` of ${d.name}` : ''} are not saved. If you ${act} now, they are lost.`;
}

// ---- deleting

/** The read the question rests on did not come. */
export const NOT_COUNTED_LINE = 'Could not count its points, so nothing was deleted. Check your connection and try again.';

/** The question before a delete: how many points go, how many elements link to it, and where the region stays. */
export function deleteAsk(name: string, shape: Shape, points: number, otherMaps: number, links = 0): string {
  const p = plural(points, 'point');
  const linked = !links ? '' : links === 1 ? ' 1 element links to it; that link goes with it.' : ` ${plural(links, 'element')} link to it; those links go with it.`;
  if (!otherMaps) return `Delete ${name} and its ${p}?${linked}`;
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
  dates: (n) => `changing the dates of ${n}`,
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

/** What an act was doing when it was stopped. */
export type Doing = 'saved' | 'undone' | 'done again' | 'deleted';

/** Its points went and it stays: how they come back. */
const putsBack = (back: 'Undo' | 'Redo' | null): string => (back ? ` ${back} puts them back.` : '');

/** A region changed by someone while a change to it was half written. `finish`: the press that does the rest; `back`: the one that puts its points back. */
export function halfWayWords(name: string, part: string | null, doing: Doing = 'saved', finish: 'Undo' | 'Redo' | null = null, back: 'Undo' | 'Redo' | null = null): string {
  const what = doing === 'deleted' ? 'you were deleting it' : `your change was being ${doing}`;
  return `Someone changed ${name} while ${what}, so the rest was not sent. It is shown as it is now.${part ? ` ${part}` : ''}${finish ? ` Press ${finish} to finish.` : ''}${putsBack(back)}`;
}

/** Its delete was sent and never answered, somebody has changed it since, and the delete can no longer land. */
export function keptBackWords(name: string, part: string | null, back: 'Undo' | 'Redo' | null): string {
  return `Someone changed ${name} while you were deleting it, so it stays.${part ? ` ${part}` : ''}${putsBack(back)}`;
}

/** Its delete landed after somebody had put points on it, or linked to it: what became of those. */
export function deletedUnderWords(name: string, points: number, links: readonly { name: string }[]): string {
  return [
    `${name} is deleted.`,
    ...(points ? [points === 1 ? 'Someone added a point to it meanwhile. That point is still in the world, but no region or line has it.' : `Someone added ${points} points to it meanwhile. Those points are still in the world, but no region or line has them.`] : []),
    ...(links.length ? [links.length === 1 ? `${links[0].name || 'An element'} was linked to it meanwhile, and that link is gone too.` : `${links.length} elements were linked to it meanwhile, and those links are gone too.`] : []),
  ].join(' ');
}

/** Its delete was sent and never answered, and somebody has changed it since: it may still go. */
export function mayStillGoWords(name: string, part: string | null): string {
  return `Someone changed ${name} while you were deleting it. The last delete was sent and not answered, so it may still go: open the map again to see.${part ? ` ${part}` : ''}`;
}

/** Taking it away would take a region from under others' links to it. `more`: than the question before the delete counted. */
export function zoneLinkedWords(name: string, links: number, doing: 'undone' | 'done again' | 'deleted', more = false): string {
  return `${name} was not ${doing}: ${plural(links, more ? 'more element' : 'element')} ${links === 1 ? 'links' : 'link'} to it now. Press Delete on its card to see what goes with it.`;
}

/** A deleted region put back: what did not come with it. Null when it came back as it was. */
export function zoneBackWords(name: string, o: { yours: boolean; links: number; cut: number }): string | null {
  if (!o.yours && !o.links && !o.cut) return null;
  return [
    `${name} is back${o.yours ? ', as yours now' : ''}.`,
    ...(o.links ? [`${plural(o.links, 'link')} to it did not come back.`] : []),
    ...(o.cut ? [`It is without ${o.cut === 1 ? 'a link' : plural(o.cut, 'link')} to what is no longer in the world.`] : []),
  ].join(' ');
}

/** Drawn or put back, and changed by someone before it was read back. */
export function zoneChangedSinceWords(name: string): string {
  return `${name} was changed somewhere else since it was sent. It is shown as it is now.`;
}

/** A change made on one that was then not saved: it falls with it, by nobody else's doing. `why`: what was said of the first. */
export function withItWords(why: string): string {
  return `${why} The change you made after it was not saved either.`;
}

/** It landed, and then its map left the world. */
export function zoneOnNoMapWords(name: string): string {
  return `${name} is in the world, and this map no longer is: someone deleted it. Go back to the world’s maps.`;
}

/** A change stopped half way by a refusal: the reason first, then what is in the world. */
export function partlyWords(why: string, part: string | null): string {
  return part ? `${why} ${part}` : why;
}

export function zoneGoneWords(name: string): string {
  return `${name} is no longer in the world. Someone deleted it somewhere else.`;
}

export function zoneMapGoneWords(name: string, notDone: string = 'saved'): string {
  return `${name} was not ${notDone}: this map is no longer in the world. Go back to the world’s maps.`;
}

export function zoneBackAlreadyWords(name: string): string {
  return `${name} is in the world already: someone put it back first. It is shown as it is now.`;
}

/** Every row landed, and the read that shows them did not come. */
export function savedUnreadWords(shape: Shape): string {
  return `The ${nounOf(shape)} is saved, and could not be read back. Check your connection and try again.`;
}
