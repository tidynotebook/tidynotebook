/** Shared geometry for document frames and their controls. */
import { pageRowClassName } from './layout-classes.ts';
import { pageGutter } from './public-layout.ts';

export function noteColumnClassName(row = false): string {
  return `self-center flex w-full max-w-note ${row ? '' : 'flex-col gap-1'}`;
}
/** The visible note side region owns the right edge of the frame. */
export function noteEditorGutterClassName(): string {
  return pageGutter;
}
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

/**
 * The space of a control that the script of another company draws later, so its
 * arrival moves nothing.
 */
export function googleButtonSpaceClassName(drawn: boolean): string {
  // The script draws a taller button first, so its space also has a limit.
  return `flex w-full flex-col ${drawn ? 'h-google-button' : 'min-h-google-button justify-center'}`;
}
/** The check stands on a line of text, whose room below it stays outside. */
export const botCheckSpaceClassName = 'h-bot-check w-full';

export const frameSidebarClass = 'w-frame-sidebar';

export const frameSideClass =
  'fixed top-frame-header bottom-0 right-0 z-20 w-frame-side flex-col border-l border-edge-subtle bg-surface';

/** The side panel as a sheet over the lower half of a short screen. */
export const frameSideSheetClass =
  'fixed inset-x-0 bottom-0 z-40 h-1/2 flex-col overflow-hidden rounded-t-xl border-t border-edge-subtle bg-card shadow-modal';

/** The text of the name of the open note in the header, in view and in edit. */
export const noteNameFieldText = `px-1 py-1 text-body`;

export const noteNameReadOnlyClassName = `min-w-0 truncate border border-transparent ${noteNameFieldText}`;

/** On a phone, a page name starts where the name of a note starts. */
export const phonePageNameClassName =
  'max-md:border max-md:border-transparent max-md:px-1';

export function noteScreenClassName(): string {
  return 'flex overflow-hidden min-w-0 flex-1 flex-col';
}
