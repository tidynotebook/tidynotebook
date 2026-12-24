import { generateUUID } from '@tidynotebook/core';
import type { CompletionFeedback } from './completion-feedback.ts';
import { UndoToast } from './undo-toast.tsx';

export function TaskCompletionToastCard({
  feedback,
  notice,
  message,
}: {
  feedback: CompletionFeedback;
  notice: NonNullable<CompletionFeedback['notice']>;
  message: string;
}) {
  return (
    <UndoToast
      message={message}
      label={`Undo completion of ${notice.task.title}`}
      announce={false}
      busy={notice.phase === 'restoring'}
      hold={notice.undoFailed === true}
      task={notice.task}
      undo={() => feedback.undo(notice, generateUUID())}
      dismiss={() => feedback.dismiss(notice)}
    />
  );
}
