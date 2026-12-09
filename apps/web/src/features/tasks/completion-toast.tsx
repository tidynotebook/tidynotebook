import { lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import type { CompletionFeedback } from './completion-feedback.ts';

// The card loads with the first completion. The status line stays on the
// first screen, so a screen reader hears each completion.
const TaskCompletionToastCard = lazy(async () => ({
  default: (await import('./completion-toast-card.tsx'))
    .TaskCompletionToastCard,
}));

export function TaskCompletionToast({
  feedback,
}: {
  feedback: CompletionFeedback;
}) {
  const notice = feedback.notice;
  const message = notice
    ? notice.undoFailed
      ? `Could not undo completion of ${notice.task.title}. Try again.`
      : `Completed "${notice.task.title}".`
    : '';
  return (
    <>
      {createPortal(
        <span role="status" data-toast-layer="" className="sr-only">
          {message && `${message} Undo is available.`}
        </span>,
        document.body,
      )}
      {notice && (
        <Suspense fallback={null}>
          <TaskCompletionToastCard
            key={notice.completionId}
            feedback={feedback}
            notice={notice}
            message={message}
          />
        </Suspense>
      )}
    </>
  );
}
