// What the page says where an app holds it and shows the world of the folder that app has open.

export const HOST_OPENING = 'Opening…';
export const HOST_NONE = 'No folder is open. Open one in Atlas, then come back.';
export const HOST_GONE = "This folder can't be reached. It may have been moved, or its drive is unplugged.";
export const HOST_UNREADABLE = "This folder's world.json can't be read, so the world can't be opened.";

// ---- a Map's picture

export const WEB_UNREACHED = "This picture is on the web, and can't be reached now.";
export const WEB_OFFLINE = "This picture is on the web, and there's no connection now.";
export const UNSAFE_ADDRESS = "This picture's address isn't a secure one, so it isn't shown here.";
export const NOT_SHOWN = "This picture can't be shown here. Atlas may show it.";
export const NOT_IN_FOLDER = "This picture's file isn't in the folder.";
export const FILE_FOR_WEB = "The picture on the web can't be reached. This is the one in the folder.";
export const FILE_FOR_UNSAFE = "This picture's address isn't a secure one. This is the one in the folder.";

// ---- the world's maps

export const NO_MAPS = 'This world has no maps yet. A map is made in Atlas.';

/** The empty parts of the world's page. With something of the folder unread, nothing is said not to be there: only that it is not in what was read. */
export function noneWords(part: 'maps' | 'layouts' | 'elements', unread: boolean): string {
  if (unread) return `No ${part === 'elements' ? 'elements to lay out' : part} in what could be read.`;
  return { maps: NO_MAPS, layouts: 'This world has no saved layouts.', elements: 'There are no elements to lay out yet. They are made in Atlas.' }[part];
}

/** The Map that was open, or that Back led to, has left the folder. */
export function mapGoneWords(name: string): string {
  return `The map ${name} is no longer in this folder.`;
}

/**
 * Files of elements that are not read, and folders of them that could not be listed: a Map among them is missing
 * from the list, and nothing else would say so.
 */
export function unreadWords(files: number, folders: number): string | null {
  const some = (n: number, one: string) => (n > 0 ? [`${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`] : []);
  const what = [...some(files, 'file'), ...some(folders, 'folder')];
  return what.length ? `${what.join(' and ')} could not be read.` : null;
}
