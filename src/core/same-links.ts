// Whether two readings of a world hold the same elements and the same links between them, as a reader's graph
// has them: a layout made from the first is then the second's too, whatever words changed.
import { worldGraph } from '@onlyworlds/sdk';
import { readerFor, type ReaderRung } from './scene';
import type { Row } from './types';

/** Every element with its type and every link, less the place a link has in its list. */
function shapeOf(rows: readonly Row[], rung: ReaderRung): string {
  const g = worldGraph({ elements: rows as Row[] }, readerFor(rung, rows));
  return JSON.stringify([g.nodes.map((n) => [n.id, n.type]), g.edges.map((e) => JSON.stringify([e.source, e.field, e.target])).sort()]);
}

export function sameLinks(a: readonly Row[], b: readonly Row[], rung: ReaderRung): boolean {
  return shapeOf(a, rung) === shapeOf(b, rung);
}
