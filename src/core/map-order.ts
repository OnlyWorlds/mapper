// A world's Maps in the world's own order: the maps that stand in no other first, each map's
// children under it, one step in, as deep as the world goes. A Map says where it stands with
// `parent_map` and its place beside its siblings with `hierarchy` (the standard's map.yaml: "Lower is
// deeper or earlier"). Siblings go by `hierarchy` (a map without one after those with one), then by
// name, then by id. A parent that is not among the rows (not served, or in the other part) reads as
// no parent, and so does a parent on a cycle: every map on a loop of parents stands at the top, with
// what hangs from it under it. Nothing is guessed from pictures, sizes or pins.

export interface Ordered<T> {
  map: T;
  /** 0 for a map at the top, 1 for its child, and so on. */
  depth: number;
}

export interface TreeRow {
  id: string;
  name: string;
  parent: string | null;
  hierarchy: number | null;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/** Siblings' order: `hierarchy` (absent last), then name, then id. */
export function siblingOrder(a: TreeRow, b: TreeRow): number {
  if (a.hierarchy !== b.hierarchy) {
    if (a.hierarchy === null) return 1;
    if (b.hierarchy === null) return -1;
    return a.hierarchy - b.hierarchy;
  }
  return byName(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** The rows as a tree, flattened in reading order, each with its depth. Every row comes out once. */
export function mapTree<T extends TreeRow>(rows: readonly T[]): Ordered<T>[] {
  const byId = new Map<string, T>();
  for (const r of rows) if (!byId.has(r.id)) byId.set(r.id, r);
  // The maps on a loop of parents (walking up from one comes back to it), found in one pass: each walk
  // up marks its maps with its own number and stops at a map seen before; a stop on its own number
  // closes a loop, from that map on.
  const onCycle = new Set<string>();
  const walkOf = new Map<string, number>();
  let walk = 0;
  for (const start of byId.keys()) {
    if (walkOf.has(start)) continue;
    walk++;
    const path: string[] = [];
    let at: string | null = start;
    while (at !== null && byId.has(at) && !walkOf.has(at)) {
      walkOf.set(at, walk);
      path.push(at);
      at = byId.get(at)!.parent;
    }
    if (at !== null && walkOf.get(at) === walk) for (let i = path.indexOf(at); i < path.length; i++) onCycle.add(path[i]);
  }
  const parentOf = (r: T): string | null => (r.parent !== null && byId.has(r.parent) && !onCycle.has(r.id) ? r.parent : null);
  const children = new Map<string | null, T[]>();
  for (const r of byId.values()) {
    const p = parentOf(r);
    const list = children.get(p);
    if (list) list.push(r);
    else children.set(p, [r]);
  }
  for (const list of children.values()) list.sort(siblingOrder);
  const out: Ordered<T>[] = [];
  // Depth first, by an explicit stack, so a world as deep as it goes never runs out of call stack.
  const stack: Ordered<T>[] = [...(children.get(null) ?? [])].reverse().map((map) => ({ map, depth: 0 }));
  while (stack.length) {
    const o = stack.pop()!;
    out.push(o);
    const kids = children.get(o.map.id);
    if (kids) for (let i = kids.length - 1; i >= 0; i--) stack.push({ map: kids[i], depth: o.depth + 1 });
  }
  return out;
}
