// The calendar a world's dates are said in, read for a map that has dates. Which one speaks is the standard's to
// say (the SDK's `speakingCalendar`); here is only what it is handed, and nothing is handed that was read in part:
//   - the World names one: that element alone. Its type is not said, so a Construct is asked for first, where
//     calendars stand by custom, then each other type the world has. Not there, or no calendar: none speaks;
//   - it names none: the world's Constructs, where one read holds them all. A calendar kept on an element of
//     another type is then not seen, and past one read a second calendar could stand in what was not read.
import { ELEMENT_TYPES } from '@onlyworlds/sdk';
import { speakingCalendar, WORLD_CALENDAR_KEY, type CalendarConfig } from '@onlyworlds/sdk/calendar';
import { isId } from '../core/rows';
import type { Row } from '../core/types';
import type { Api } from './api';

/** The most rows one read answers. */
const ONE_READ = 1000;

export interface CalendarWorld {
  api: Pick<Api, 'byIds' | 'onePage'>;
  meta: { counts?: { types?: unknown } | null };
  store: { get(id: string): Row | undefined };
  lists: ReadonlyMap<string, Row[]>;
}

const speaking = (world: object, rows: readonly Row[]): CalendarConfig | null => speakingCalendar(world, rows)?.config ?? null;

/** Rejects where a read fails: nothing is known then, and the next map asks again. */
export async function readCalendar(ws: CalendarWorld, signal?: AbortSignal): Promise<CalendarConfig | null> {
  const { api, meta, store, lists } = ws;
  const count = (type: string): number | null => {
    const n = (meta.counts?.types as Record<string, unknown> | undefined)?.[type];
    return typeof n === 'number' ? n : null;
  };
  const named = (meta as Record<string, unknown>)[WORLD_CALENDAR_KEY] ?? null;
  if (named !== null) {
    if (typeof named !== 'string' || !isId(named)) return speaking(meta, []);
    const held = store.get(named);
    if (held) return speaking(meta, [held]);
    for (const type of ['construct', ...ELEMENT_TYPES.filter((t) => t !== 'construct')]) {
      if (count(type) === 0) continue;
      const [row] = await api.byIds(type, [named], undefined, signal);
      if (row) return speaking(meta, [row]);
    }
    return speaking(meta, []);
  }
  if ((count('construct') ?? 0) > ONE_READ) return null;
  const list = lists.get('construct');
  if (list) return list.length > ONE_READ ? null : speaking(meta, list);
  if (count('construct') === 0) return null;
  const page = await api.onePage('construct', ONE_READ, signal);
  return page.whole ? speaking(meta, page.rows) : null;
}
