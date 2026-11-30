/** A reserved column keeps the page clear of an open desktop panel. */
import type { ReactNode, HTMLAttributes } from 'react';
import {
  frameNoticeRowClassName,
  noteNoticeColumn,
  noticeStack,
} from './frame-classes.ts';
import { pageColumnClassName } from './layout-classes.ts';
import { Stack } from './primitives.tsx';
import { Region } from './scroll-region.tsx';
export function ApplicationContent({
  children,
  sidebar,
  sideRegion,
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  readonly sidebar?: boolean;
  readonly sideRegion?: boolean;
}): ReactNode {
  const columns = sidebar
    ? sideRegion
      ? 'md:grid-cols-frame-both'
      : 'md:grid-cols-frame-sidebar'
    : sideRegion
      ? 'grid-cols-frame-side'
      : 'grid-cols-1';
  return (
    <div
      {...props}
      className={`grid flex-1 overflow-hidden ${columns} ${className}`}
    >
      {sidebar ? <div aria-hidden="true" className="hidden md:block" /> : null}
      <Region bounded>{children}</Region>
      {sideRegion && <div aria-hidden="true" />}
    </div>
  );
}

export function FrameNotices({
  note,
  children,
}: {
  readonly note: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <div className={frameNoticeRowClassName(note)}>
      <div
        className={
          note ? `min-w-0 flex-1 ${noteNoticeColumn}` : pageColumnClassName()
        }
      >
        <Stack gap={4} padY={4} className={noticeStack}>
          {children}
        </Stack>
      </div>
    </div>
  );
}
