// The pointer goes through one mode at a time. Look: a drag pans, a press selects; on a board, a drag
// that starts on a Pin moves that Pin; a finger moves it only once it was held still on it, since a finger that
// means the map lands on a Pin often. Tool: the press and the drag are the tool's (a region being drawn,
// an outline being changed), and nothing on the map is selected; a drag with the middle button, or with
// Space held, still pans. The camera owns the wheel, the pinch and two fingers in every mode; a mode owns
// only the single pointer's press and drag.
export interface ModeHost {
  /** Pan the camera by screen pixels (a person's drag). */
  pan(dx: number, dy: number): void;
  /** A press at a screen point: what is under it is selected. `main`: the main button, a finger or a pen. */
  press(sx: number, sy: number, touch: boolean, main?: boolean, t?: number): void;
  /** How far this press may slip before it is a drag, asked as it goes down (absent: SLOP). */
  slop?(cx: number, cy: number): number;
  /** The person's camera gesture ended: the address may take the camera. */
  gestureEnded(): void;
  /**
   * On a board, the Pin a drag starting here would move (hit-tested at `down`; on touch the nearest
   * one only), or null: the drag pans. Without a board, always null.
   */
  grab?(cx: number, cy: number, touch: boolean): string | null;
  /** A finger held still long enough has the Pin now: it shows so. */
  lift?(id: string): void;
  /** The grabbed Pin follows the pointer (client pixels), drawn where it would land. */
  dragPin?(id: string, cx: number, cy: number): void;
  /** The drag ended over this point: the Pin is moved there (a drag ending where it began sends nothing). */
  dropPin?(id: string, cx: number, cy: number): void;
  /** The drag was cut (a second finger, a cancel): the Pin goes back and nothing is sent. */
  dragCancel?(id: string): void;
  /** The tool in hand, in the tool mode. */
  tool?: PointerTool | null;
  /** Space is held: the main button pans too. */
  spaceHeld?: boolean;
}

/** What takes the pointer in the tool mode. */
export interface PointerTool {
  /** The main button (or a finger) went down: whether the tool takes it; when not, a drag pans. */
  down(e: PointerEvent): boolean;
  move(e: PointerEvent): void;
  up(e: PointerEvent): void;
  /** Cut by a second finger: what this pointer began is let go. */
  cancel(): void;
  /** A press the tool did not take, that moved nothing. */
  pressed(): void;
}

export interface Mode {
  down(host: ModeHost, e: PointerEvent): void;
  move(host: ModeHost, e: PointerEvent): void;
  up(host: ModeHost, e: PointerEvent): void;
  cancel(host: ModeHost): void;
}

/** How far a pointer moves, in CSS pixels, before a press becomes a drag. */
export const SLOP = 6;

/** How long a finger rests on a Pin before a drag moves the Pin and not the map. A mouse and a pen take it at once. */
export const HOLD_MS = 350;

const isTouch = (e: PointerEvent) => e.pointerType === 'touch' || e.pointerType === 'pen';

function lookMode(): Mode {
  let start: { x: number; y: number; lx: number; ly: number; dragging: boolean; slop: number; finger: boolean; grab: string | null; host: ModeHost } | null = null;
  let holding: ReturnType<typeof setTimeout> | undefined;
  return {
    down(h, e) {
      clearTimeout(holding);
      const finger = e.pointerType === 'touch';
      // Only the main button starts a drag of a Pin; a right or middle press pans as before.
      const grab = e.button === 0 && !finger ? h.grab?.(e.clientX, e.clientY, isTouch(e)) ?? null : null;
      start = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, dragging: false, slop: h.slop?.(e.clientX, e.clientY) ?? SLOP, finger, grab, host: h };
      if (!finger || !h.grab) return;
      const s = start;
      holding = setTimeout(() => {
        if (start !== s || s.dragging) return;
        s.grab = h.grab?.(s.x, s.y, true) ?? null;
        if (s.grab) h.lift?.(s.grab);
      }, HOLD_MS);
    },
    move(h, e) {
      if (!start) return;
      if (!start.dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > start.slop) start.dragging = true;
      if (!start.dragging) return;
      if (start.grab) h.dragPin?.(start.grab, e.clientX, e.clientY);
      else h.pan(e.clientX - start.lx, e.clientY - start.ly);
      start.lx = e.clientX;
      start.ly = e.clientY;
    },
    up(h, e) {
      if (!start) return;
      const s = start;
      start = null;
      clearTimeout(holding);
      if (s.dragging && s.grab) return h.dropPin?.(s.grab, e.clientX, e.clientY);
      if (s.dragging) return h.gestureEnded();
      // Held and let go where it was: nothing moved, and it is a press.
      if (s.grab && s.finger) h.dragCancel?.(s.grab);
      h.press(e.clientX, e.clientY, isTouch(e), e.button === 0, e.timeStamp);
    },
    cancel(h) {
      const s = start;
      start = null;
      clearTimeout(holding);
      if (s?.grab && (s.dragging || s.finger)) (h ?? s.host).dragCancel?.(s.grab);
    },
  };
}

function toolMode(): Mode {
  let start: { x: number; y: number; lx: number; ly: number; dragging: boolean; mine: boolean; main: boolean } | null = null;
  return {
    down(h, e) {
      const main = e.button === 0 && !h.spaceHeld;
      start = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, dragging: false, main, mine: main && !!h.tool?.down(e) };
    },
    move(h, e) {
      if (!start) return;
      if (start.mine) return h.tool?.move(e);
      if (!start.dragging && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP) start.dragging = true;
      if (!start.dragging) return;
      h.pan(e.clientX - start.lx, e.clientY - start.ly);
      start.lx = e.clientX;
      start.ly = e.clientY;
    },
    up(h, e) {
      const s = start;
      start = null;
      if (!s) return;
      if (s.mine) h.tool?.up(e);
      else if (s.dragging) h.gestureEnded();
      else if (s.main) h.tool?.pressed();
    },
    cancel(h) {
      const s = start;
      start = null;
      if (s?.mine) h.tool?.cancel();
    },
  };
}

export type ModeName = 'look' | 'tool';

export function makeModes(): Record<ModeName, Mode> {
  return { look: lookMode(), tool: toolMode() };
}
