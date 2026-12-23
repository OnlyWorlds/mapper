// The moment a map from this computer is in its world: the points that were sketch elements fill, one after
// the other, all of them within the same short time however many there are. It is drawn and nothing else: no
// press waits for it. Pure.

/** How long the words stand beside the map's name, and within which every point has filled. */
export const MOMENT_MS = 950;
/** The longest step from one point to the next, and how long all of them may take. */
const STEP_MS = 140;
const ALL_MS = 850;

/** The points still hollow this long after the save, of these in their order. */
export function stillHollow(points: readonly string[], ms: number): string[] {
  const step = Math.min(STEP_MS, ALL_MS / Math.max(1, points.length));
  return points.filter((_, i) => ms < (i + 1) * step);
}
