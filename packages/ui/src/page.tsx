import { useContext, type ReactNode } from 'react';
import { Stack } from './primitives.tsx';
import { pageGutter } from './public-layout.ts';
import { FrameSide } from './frame-side.tsx';
import { FrameSideTarget } from './frame-side-context.ts';
import { PageSections } from './page-sections.tsx';
import {
  pageColumnClassName,
  pageRowClassName,
  pageSectionsShown,
  type PageSection,
} from './layout-classes.ts';

/**
 * The frame of one route.
 *
 * The page owns the `main` landmark, so a route renders exactly one of them
 * and a child state returns a section instead of a second landmark.
 *
 * Every page uses one centred 720 px column. Sections stay inside that
 * column. The note editor retains its own document measure and outline.
 * Two or more sections add a list to the side region.
 */
export function Page({
  children,
  emptyState,
  sections,
}: {
  readonly children: ReactNode;
  readonly emptyState?: ReactNode;
  readonly sections?: readonly PageSection[] | undefined;
}): ReactNode {
  const { overlay } = useContext(FrameSideTarget);
  return (
    <main
      className={`${pageRowClassName()} ${pageGutter} min-h-full shrink-0 py-6 narrow-coarse:py-4`}
    >
      <Stack gap={{ fine: 4, coarse: 3 }} className={pageColumnClassName()}>
        {children}
        {emptyState ? (
          <div
            data-page-empty=""
            className="flex flex-1 items-center justify-center"
          >
            {emptyState}
          </div>
        ) : null}
      </Stack>
      {sections && pageSectionsShown(sections) ? (
        <FrameSide>
          <div className={overlay ? undefined : 'pt-6 narrow-coarse:pt-4'}>
            <PageSections sections={sections} overlay={overlay} />
          </div>
        </FrameSide>
      ) : null}
    </main>
  );
}
