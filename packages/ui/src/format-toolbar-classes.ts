import {
  fixedRegionClasses,
  horizontalScrollFadeClassName,
} from './scroll-classes.ts';

export function formatToolbarFrameClassName(): string {
  return `flex shrink-0 ${fixedRegionClasses('bottom')}`;
}

export function formatToolbarColumnClassName(): string {
  return `flex min-w-0 max-w-note flex-1 ms-note-toolbar-edge me-2 coarse:ms-note-toolbar-touch-edge ${horizontalScrollFadeClassName('page')}`;
}

export function formatToolbarClassName(): string {
  return 'flex items-center min-w-0 gap-1 py-2 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:not-coarse:px-1 max-md:not-coarse:scroll-px-1 md:flex-wrap';
}

export function formatToolGroupClassName(): string {
  return 'flex shrink-0 items-center gap-1';
}
