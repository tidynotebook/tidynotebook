import { Inset, Button, Notice } from '@tidynotebook/ui';
/**
 * The notice that one open note shows while a Review waits (record 0087).
 *
 * The note reads the Reviews of this device from the store and reads them
 * again when a Review of the note is recorded or cleared, so an answer that
 * merged reaches the open note without a reload. `lib/review.ts` decides the
 * one event and its words. Review opens the comparison, and Dismiss clears
 * that event on this device only.
 */
import { useCallback, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { LocalStore } from '@tidynotebook/sync';

import { reviewDismissFailed, reviewNotice } from '../../lib/review.ts';
import { useReviews } from './use-reviews.ts';

/** The notice of the Review that the open note offers, or nothing. */
export function ReviewNoticeBar({
  store,
  accountId,
  workspaceId,
  fileId,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
}): ReactNode {
  const navigate = useNavigate();
  const notice = reviewNotice(
    useReviews(store, accountId, workspaceId, fileId),
  );
  const [failed, setFailed] = useState(false);

  const dismiss = useCallback(
    (reviewId: string): void => {
      void store.clearReview(accountId, workspaceId, reviewId).then(
        () => {
          setFailed(false);
        },
        () => {
          setFailed(true);
        },
      );
    },
    [store, accountId, workspaceId],
  );

  if (notice === null) return null;
  return (
    <Inset as="div">
      <Notice
        tone="info"
        message={failed ? reviewDismissFailed : notice.message}
      >
        <Button
          variant="secondary"
          size="compact"
          onClick={() => {
            void navigate(`/w/${workspaceId}/notes/${fileId}/review`);
          }}
        >
          Review
        </Button>
        <Button
          variant="ghost"
          size="compact"
          onClick={() => {
            dismiss(notice.reviewId);
          }}
        >
          Dismiss
        </Button>
      </Notice>
    </Inset>
  );
}
