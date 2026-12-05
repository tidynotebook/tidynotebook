import {
  fixedRegionClasses,
  horizontalScrollFadeClassName,
} from './scroll-classes.ts';

export function formatToolbarFrameClassName(): string {
  return `flex shrink-0 ${fixedRegionClasses('bottom')}`;
}

export const formatToolbarInsetClassName =
  'basis-note-toolbar-edge coarse:basis-note-toolbar-touch-edge';

export function formatToolbarColumnClassName(): string {
  return `flex min-w-0 w-max max-w-note-toolbar-width flex-none me-2 ${horizontalScrollFadeClassName('page')}`;
}

export function formatToolbarClassName(): string {
  return 'flex items-center min-w-0 gap-1 py-2 overflow-x-auto overscroll-x-contain max-md:not-coarse:px-1 max-md:not-coarse:scroll-px-1';
}

export function formatToolGroupClassName(): string {
  return 'flex shrink-0 items-center gap-1';
}
