// Types for the played keel, as the unit tests use it (walk/keel.mjs).
type KeelRow = { id: string } & Record<string, unknown>;
export interface MintedRow {
  id: string;
  key: string;
  world: string;
  account: string;
  token: string;
  idem: string | null;
  revoked: boolean;
  keep: boolean;
  bound: boolean;
  scope: string;
}
export interface PlayedKeel {
  worlds: Map<string, { rows: Map<string, Map<string, Record<string, unknown>>> }>;
  log: { m: string; path: string; q: string; pin: string | null; key: string | null; bearer: string | null; ifMatch: string | null; idem: string | null; body: string | null; at: number }[];
  writes: string[];
  counted: number;
  keys: Record<string, { world: string; scope: string; kind: string; role: string; account: string; membership?: string | null; revoked?: boolean }>;
  tokens: Map<string, { id: string; account: string; client: string; revoked: boolean; ended?: boolean }>;
  minted: MintedRow[];
  /** What the media host holds, by object key. */
  media: Map<string, { bytes: number; type: string; world: string; body: Uint8Array }>;
  tickets: Map<string, { world: string; account: string; spent: boolean; reported: boolean; key: string | null }>;
  holdReports: boolean;
  newToken(account: string, client?: string): { token: string; id: string };
  endToken(token: string): void;
  liveKeys(): MintedRow[];
  fault(f: { on: (req: { m: string; path: string; q: string; idem: string | null; body: string | null; key: string | null; bearer: string | null }) => boolean; then: unknown; delayMs?: number }): void;
  clearFaults(): void;
  land(): unknown[];
  handle(req: { method: string; url: string; headers: Record<string, string>; body?: string | null }): unknown;
  row(world: string, type: string, id: string): KeelRow | null;
  rows(world: string, type: string): KeelRow[];
  patchDirect(world: string, type: string, id: string, partial: Record<string, unknown>): KeelRow;
  deleteDirect(world: string, type: string, id: string): void;
}
export function playedKeel(o: {
  worlds?: { id: string; name?: string; pin?: string | null; proposals?: boolean; seqStart?: number; linkBar?: number; ticketsPerDay?: number; imageRoom?: number; owner?: string; members?: Record<string, { role: string; membership?: string }>; rows?: Record<string, Record<string, unknown>[]> }[];
  keys?: Record<string, { world: string; scope: string; kind: string; role: string; account: string; membership?: string | null }>;
  accounts?: Record<string, { pin?: string | null }>;
  /** Fields a type has that the page's SDK does not know, by type. */
  extraFields?: Record<string, string[]>;
}): PlayedKeel;
export function keelFetch(keel: PlayedKeel): typeof fetch;
