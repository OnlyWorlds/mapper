// Types for the played keel, as the unit tests use it (walk/keel.mjs).
type KeelRow = { id: string } & Record<string, unknown>;
export interface PlayedKeel {
  log: { m: string; path: string; q: string; pin: string | null; key: string | null; ifMatch: string | null; idem: string | null; body: string | null; at: number }[];
  writes: string[];
  counted: number;
  fault(f: { on: (req: { m: string; path: string; idem: string | null; body: string | null }) => boolean; then: unknown; delayMs?: number }): void;
  clearFaults(): void;
  row(world: string, type: string, id: string): KeelRow | null;
  rows(world: string, type: string): KeelRow[];
  patchDirect(world: string, type: string, id: string, partial: Record<string, unknown>): KeelRow;
  deleteDirect(world: string, type: string, id: string): void;
}
export function playedKeel(o: {
  worlds?: { id: string; name?: string; pin?: string | null; proposals?: boolean; seqStart?: number; rows?: Record<string, Record<string, unknown>[]> }[];
  keys?: Record<string, { world: string; scope: string; kind: string; role: string; account: string; membership?: string | null }>;
  accounts?: Record<string, { pin?: string | null }>;
}): PlayedKeel;
export function keelFetch(keel: PlayedKeel): typeof fetch;
