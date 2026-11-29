/** A reserved column keeps the page clear of an open desktop panel. */
import type { ReactNode, HTMLAttributes } from 'react';
import {
  frameNoticeRowClassName,
  noteNoticeColumn,
  noticeStack,
} from './frame-classes.ts';
import { pageColumnClassName, pageSideClassName } from './layout-classes.ts';
import { Stack } from './primitives.tsx';
import { Region } from './scroll-region.tsx';
const columns = {
  narrow: 'md:grid-cols-sidebar-narrow',
  medium: 'md:grid-cols-sidebar-medium',
  wide: 'md:grid-cols-sidebar-wide',
  widest: 'md:grid-cols-sidebar-widest',
} as const;
export type SidebarWidth = keyof typeof columns;
export function ApplicationContent({
  children,
  sidebar,
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  readonly sidebar?: SidebarWidth | undefined;
}): ReactNode {
  return (
    <div
      {...props}
      className={`grid flex-1 grid-cols-1 overflow-hidden ${sidebar ? columns[sidebar] : ''} ${className}`}
    >
      {sidebar ? <div aria-hidden="true" className="hidden md:block" /> : null}
      <Region bounded>{children}</Region>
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
      {note ? <div className={pageSideClassName()} aria-hidden="true" /> : null}
    </div>
  );
}

export function sidebarInsetClassName(size: {
  readonly collapsed: boolean;
  readonly step: SidebarWidth;
}): string {
  return size.collapsed ? 'md:grid-cols-1' : columns[size.step];
}
