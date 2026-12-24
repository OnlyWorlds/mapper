// What the map's tools ask of the board they work on. Two boards answer: a world's, whose acts are writes
// (work/board.ts), and a draft's, whose acts change the map kept on this computer (work/draft-board.ts). The
// tools (ui/zones.ts, ui/board.ts) know no more of either than this.
import type { Outline } from '../core/outline';
import type { Difference } from '../core/outline-diff';
import type { Row } from '../core/types';
import type { ZoneWhat } from '../core/zone-words';
import type { Board, OpenDrawing } from './board';
import type { ZoneEnd } from './zones';

/** The acts on regions and lines. */
export interface ZoneSide {
  /** The ones whose drawing, outline or delete has not landed: drawn hollow. */
  readonly saving: readonly string[];
  readonly savingLine: string | null;
  /** It takes no other act until the one under way ends. */
  held(id: string): boolean;
  waiting(id: string): boolean;
  /** Its row as it is, or as it will be once what is queued on it lands. */
  rowNow(id: string): Row | null;
  /**
   * One drawn. `onEnd` is told how it ended; `whole`: refused with nothing of it kept, so it can be handed back as
   * it was; and the id it has, where that is another than the outline's.
   */
  draw(o: Outline, fields: Record<string, unknown>, onEnd?: (end: ZoneEnd, whole: boolean, id?: string) => void): boolean;
  outline(before: Outline, after: Outline, onEnd?: (end: ZoneEnd, whole: boolean) => void): boolean;
  fields(id: string, map: string, fields: Record<string, unknown>, what: ZoneWhat): boolean;
  remove(id: string, map: string, asked: Difference, links?: readonly string[]): boolean;
}

/** What drawing and changing regions and lines needs of a board. */
export interface ZoneBoard {
  /** What is in hand on the map and not yet the board's: the page asks before it is left. */
  drawing: OpenDrawing | null;
  /** What was refused after it was let go of, and is kept until its map has room for it. */
  keptDrawings: readonly OpenDrawing[];
  readonly off: string | null;
  readonly takesActs: boolean;
  on(fn: () => void): () => void;
  retry(): void;
  /** Something the person should know that no act of the board's says. */
  tell(words: string): void;
  readonly zones: ZoneSide;
}

/** What the whole panel needs: the list, the sketches, the lines under the bar. */
export interface PanelBoard
  extends ZoneBoard,
    Pick<
      Board,
      | 'lastType' | 'saves' | 'unconfirmed' | 'busy' | 'seen' | 'canAct' | 'place' | 'move' | 'takeOut' | 'canPutBack'
      | 'undoLast' | 'redoLast' | 'canUndo' | 'canRedo' | 'undoSaid' | 'redoSaid'
      | 'sketchesOn' | 'addSketch' | 'moveSketch' | 'deleteSketch' | 'sketchNoteSaid' | 'promote' | 'promoted'
      | 'linkDrafts' | 'link' | 'makeRelation' | 'madeLine' | 'placeMade' | 'madeSeen'
      | 'status' | 'statusRetry' | 'statusGood' | 'shown' | 'ask' | 'submitPin' | 'cancelPin'
    > {}
