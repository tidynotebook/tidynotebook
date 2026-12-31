import { pageRowClassName } from './layout-classes.ts';
import { focusOutline } from './control-classes.ts';
import { noteNameFieldText } from './frame-classes.ts';
import { pageGutter } from './public-layout.ts';
import { transitionSurface } from './motion.ts';

/**
 * Each box around the editor clips at its edge. It holds the page gutter inside
 * that edge, so a source that hangs beside the text, and a control before it,
 * can use the gutter.
 */
const holdsGutter = `-mx-6 narrow-coarse:-mx-4 ${pageGutter}`;

export function noteFrameClassName(): string {
  return `flex overflow-hidden min-w-0 flex-1 flex-col ${holdsGutter}`;
}

/** Keep the editor bounded when phone find controls need visible overflow. */
export function noteEditorHostClassName(): string {
  return `min-h-0 flex-1 overflow-hidden max-lg:pointer-coarse:overflow-visible ${holdsGutter}`;
}

export function noteRowClassName(): string {
  return `${pageRowClassName()} overflow-hidden flex-1 ${holdsGutter}`;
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
