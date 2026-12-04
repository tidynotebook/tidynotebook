import { fixedRegionClasses } from './scroll-classes.ts';

export function formatToolbarFrameClassName(): string {
  return `flex shrink-0 ${fixedRegionClasses('bottom')}`;
}

export function formatToolbarColumnClassName(): string {
  return 'relative flex min-w-0 max-w-note flex-1 ms-note-toolbar-edge me-2 coarse:ms-note-toolbar-touch-edge data-scroll-start:before:pointer-events-none data-scroll-start:before:absolute data-scroll-start:before:inset-y-0 data-scroll-start:before:left-0 data-scroll-start:before:z-10 data-scroll-start:before:w-3 data-scroll-start:before:bg-linear-to-r data-scroll-start:before:from-app data-scroll-start:before:to-transparent data-scroll-end:after:pointer-events-none data-scroll-end:after:absolute data-scroll-end:after:inset-y-0 data-scroll-end:after:right-0 data-scroll-end:after:z-10 data-scroll-end:after:w-3 data-scroll-end:after:bg-linear-to-l data-scroll-end:after:from-app data-scroll-end:after:to-transparent';
}

export function formatToolbarClassName(): string {
  return 'flex items-center min-w-0 gap-1 py-2 max-md:overflow-x-auto max-md:overscroll-x-contain max-md:not-coarse:px-1 max-md:not-coarse:scroll-px-1 md:flex-wrap';
}

export function formatToolGroupClassName(): string {
  return 'flex shrink-0 items-center gap-1';
}
