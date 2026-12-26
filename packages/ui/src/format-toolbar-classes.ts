import { fixedRegionClasses } from './scroll-classes.ts';
import { horizontalScrollFadeClassName } from './scroll-fade-classes.ts';

export function formatToolbarFrameClassName(): string {
  // The end padding keeps the last tool clear of the edge of the column.
  return `flex shrink-0 pe-2 ${fixedRegionClasses('bottom')}`;
}

export const formatToolbarInsetClassName =
  'basis-note-toolbar-edge coarse:basis-note-toolbar-touch-edge';

export function formatToolbarColumnClassName(): string {
  // The row has a padding for the focus ring, and the margin takes it back, so
  // the first glyph stays above the first letter of the note.
  return `flex min-w-0 w-max max-w-full flex-none md:not-coarse:-ms-1 ${horizontalScrollFadeClassName('page')}`;
}

export function formatToolbarClassName(): string {
  return 'flex items-center min-w-0 gap-2 py-2 overflow-x-auto overscroll-x-contain not-coarse:px-1 not-coarse:scroll-px-1';
}

export function formatToolGroupClassName(): string {
  // A finger has 44 px for each tool already. With no gap, a phone of 384 to
  // 402 px shows a part of the next tool, so a person sees that the row scrolls.
  return 'flex shrink-0 items-center gap-1 coarse:gap-0';
}
