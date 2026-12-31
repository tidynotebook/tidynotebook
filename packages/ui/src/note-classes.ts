import { pageRowClassName } from './layout-classes.ts';
import { focusOutline } from './control-classes.ts';
import { noteNameFieldText } from './frame-classes.ts';
import { transitionSurface } from './motion.ts';

export function noteFrameClassName(): string {
  return 'flex overflow-hidden min-w-0 flex-1 flex-col max-lg:pointer-coarse:overflow-visible';
}

/**
 * Keep the editor bounded, but not on a phone: its find controls and the source
 * of a marker beside the text stand in the margin of the page.
 */
export function noteEditorHostClassName(): string {
  return 'min-h-0 flex-1 overflow-hidden max-lg:pointer-coarse:overflow-visible';
}

export function noteRowClassName(): string {
  return `${pageRowClassName()} overflow-hidden flex-1 max-lg:pointer-coarse:overflow-visible`;
}

export function noteSideRegionClassName(): string {
  return 'flex h-note-side overflow-hidden flex-col';
}

export function noteOutlineScrollClassName(): string {
  return 'overflow-hidden overflow-y-auto';
}

export function noteNameFieldClassName(): string {
  return `absolute inset-0 w-full min-w-0 max-w-full truncate rounded-md border border-transparent focus:border-edge-line bg-transparent ${noteNameFieldText} text-strong ${transitionSurface} hover:bg-hover ${focusOutline}`;
}

export const noteNameFieldContainer =
  'relative inline-grid min-w-0 max-w-full coarse:h-touch-target';

export const noteNameFieldMeasure = `invisible overflow-hidden whitespace-pre border border-transparent ${noteNameFieldText}`;
