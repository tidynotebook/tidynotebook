import { focusOutlineInset } from './control-classes.ts';

/**
 * The layout of the command palette: a field band, one scroll area of
 * groups, and a status band.
 *
 * One horizontal inset holds every part, so the search glyph, the text of
 * the field, a group label and the text of a row start on one line. The
 * list keeps half of the inset and each row takes the other half, which is
 * the room of its fill. The bands and the groups separate by the overlay
 * edge, so a person sees each part of the dialog on the overlay plane.
 */
export const commandLayoutClasses = {
  frame: 'flex min-h-0 flex-1 flex-col overflow-hidden',
  header:
    'flex shrink-0 items-center gap-3 border-b border-overlay-edge px-4 py-2',
  results: 'min-h-0 flex-1 overflow-y-auto overscroll-contain',
  resultsDesktop: 'max-h-96',
  /** The shared focus ring, inside the edge, as the band clips outside it. */
  field: focusOutlineInset,
  list: 'flex list-none flex-col px-2 py-2 narrow-coarse:px-1 empty:hidden',
  groupLabel:
    'px-2 pb-1 pt-3 narrow-coarse:px-3 text-group text-muted select-none',
  firstGroupLabel:
    'px-2 pb-1 pt-1 narrow-coarse:px-3 text-group text-muted select-none',
  /** A later group: the space above the edge, then the label under it. */
  groupStart: 'pt-2',
  groupDivider: 'border-t border-overlay-edge',
  message: 'px-4 py-2 text-secondary text-muted',
  footer:
    'flex shrink-0 items-center justify-between gap-3 border-t border-overlay-edge px-4 py-2 text-secondary text-muted',
} as const;
