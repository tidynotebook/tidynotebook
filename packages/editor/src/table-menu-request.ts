/** What the editor and the application say to each other about a table menu. */
import { Facet, MapMode, type ChangeDesc } from '@codemirror/state';
import type { FormatContext } from './format-context.ts';

/** A place on the screen, in the coordinates of the viewport. */
export type ScreenRect = {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
};

/** What a grip asks for: the menu of its row or its column. */
export type TableMenuRequest = {
  readonly kind: 'row' | 'column';
  /**
   * The place of the cell of the grip in the text as it is now, which the
   * actions act on. It is null when another person removed the cell.
   */
  readonly pos: () => number | null;
  /** The grip, where the menu opens. */
  readonly anchor: ScreenRect;
  /** What the cell allows: a header row, one column, its alignment. */
  readonly context: FormatContext;
  /**
   * Tells the editor that the menu closed, so the row or the column that it
   * marked for the menu goes back to rest.
   */
  readonly onClose: () => void;
};

/** Opens the menu of one row or one column. The application renders it. */
export type TableMenuOpener = (request: TableMenuRequest) => void;

/** The opener of the menu of a table, which the application states. */
export const tableMenuOpener = Facet.define<
  TableMenuOpener,
  TableMenuOpener | null
>({ combine: (values) => values.at(-1) ?? null });

/** Where the cell at `pos` is after some changes, or null when it is gone. */
export function cellAfter(
  pos: number | null,
  changes: ChangeDesc,
): number | null {
  return pos === null ? null : changes.mapPos(pos, 1, MapMode.TrackDel);
}
