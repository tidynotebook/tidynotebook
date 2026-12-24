/** Shared geometry for document frames and their controls. */
import { pageRowClassName } from './layout-classes.ts';
import { focusOutline } from './control-classes.ts';
import { transitionSurface } from './motion.ts';
import { pageGutter } from './public-layout.ts';

export function noteColumnClassName(row = false): string {
  return `self-center flex w-full max-w-note ${row ? '' : 'flex-col gap-1'}`;
}
export function noteScreenClassName(): string {
  return 'flex overflow-hidden min-w-0 flex-1 flex-col';
}
export function noteFrameClassName(): string {
  return 'flex overflow-hidden min-w-0 flex-1 flex-col';
}
/** Keep the editor bounded when phone find controls need visible overflow. */
export function noteEditorHostClassName(): string {
  return 'min-h-0 flex-1 overflow-hidden max-lg:pointer-coarse:overflow-visible';
}
/** The visible note side region owns the right edge of the frame. */
export function noteEditorGutterClassName(): string {
  return pageGutter;
}
export function noteRowClassName(): string {
  return `${pageRowClassName()} overflow-hidden flex-1`;
}
/** A short sheet scrolls as a whole, so each part keeps a useful height. */
export function noteSideRegionClassName(): string {
  return 'flex h-full min-h-144 overflow-hidden flex-col';
}
export function noteOutlineScrollClassName(): string {
  return 'overflow-hidden overflow-y-auto';
}
export function noteNameFieldClassName(): string {
  return `absolute inset-0 w-full min-w-0 max-w-full truncate rounded-md border border-transparent focus:border-edge-line bg-transparent ${noteNameFieldText} text-strong ${transitionSurface} hover:bg-hover ${focusOutline}`;
}
export const noteNameFieldText = `px-1 py-1 text-body`;
export const noteNameReadOnlyClassName = `min-w-0 truncate border border-transparent ${noteNameFieldText}`;
export const noteNameFieldContainer =
  'relative inline-grid min-w-0 max-w-full coarse:h-touch-target';
export const noteNameFieldMeasure = `invisible overflow-hidden whitespace-pre border border-transparent ${noteNameFieldText}`;
export function frameContentClassName(): string {
  return 'flex overflow-hidden flex-1 flex-col overflow-y-auto';
}
export function frameNoticeRowClassName(note = false): string {
  return `${pageRowClassName()} shrink-0 ${note ? noteEditorGutterClassName() : pageGutter}`;
}
export const noteNoticeColumn =
  'grid grid-cols-note-text fine-hover:grid-cols-note-text-grip';
export const noticeStack = 'col-start-2 empty:hidden';

export const syncStatusClassNames = {
  status: 'flex min-w-0 flex-1 items-start gap-2 py-1',
  dotFrame: 'flex h-5 shrink-0 items-center',
  line: 'min-w-0 flex-1 text-muted',
} as const;

export const frameSidebarClass = 'w-frame-sidebar';

export const frameSideClass =
  'fixed top-frame-header bottom-0 right-0 z-20 w-frame-side flex-col border-l border-edge-subtle bg-surface';

/** The side panel as a sheet over the lower half of a short screen. */
export const frameSideSheetClass =
  'fixed inset-x-0 bottom-0 z-40 h-1/2 flex-col overflow-hidden rounded-t-xl border-t border-edge-subtle bg-card shadow-modal';
