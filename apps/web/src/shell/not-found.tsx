/**
 * The page of an address that names no page of the frame.
 *
 * It is a page of the workspace frame and not a bare sentence: the sidebar and
 * the breadcrumb stay, and the page holds the one title, one sentence, and the
 * back control of every page to the notes.
 */
import type { ReactNode } from 'react';
import { Inline, Page, PageHeader } from '@tidynotebook/ui';
import { useParams } from 'react-router';
import { AllNotesAction } from './all-notes-action.tsx';
import { useDocumentTitle } from './document-title.ts';
import { notFoundTitle } from './not-found-title.ts';

/** Shown for an address under a workspace that names no route. */
export function NotFoundView(): ReactNode {
  const { workspaceId } = useParams();
  useDocumentTitle(notFoundTitle);
  return (
    <Page>
      <PageHeader
        title={notFoundTitle}
        description="The link may be out of date."
      />
      <Inline as="div">
        <AllNotesAction workspaceId={workspaceId} />
      </Inline>
    </Page>
  );
}
