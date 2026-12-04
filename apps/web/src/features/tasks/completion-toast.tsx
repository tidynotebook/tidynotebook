import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Toast } from '@notesapp/ui';
import { generateUUID } from '@notesapp/core';
import { taskRowButton } from '../../lib/task-completion-selection.ts';
import type { CompletionFeedback } from './completion-feedback.ts';

const undoNoticeMs = 8000;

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
        <TaskCompletionToastCard
          key={notice.completionId}
          feedback={feedback}
          notice={notice}
          message={message}
        />
      )}
    </>
  );
}

function TaskCompletionToastCard({
  feedback,
  notice,
  message,
}: {
  feedback: CompletionFeedback;
  notice: NonNullable<CompletionFeedback['notice']>;
  message: string;
}) {
  const [interacting, setInteracting] = useState({
    focused: false,
    hovered: false,
  });
  const busy = notice.phase === 'restoring';
  const failure = notice.undoFailed;
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (busy || failure || interacting.focused || interacting.hovered) return;
    const timer = setTimeout(() => feedback.dismiss(notice), undoNoticeMs);
    return () => clearTimeout(timer);
  }, [notice, feedback, busy, failure, interacting]);

  async function undo(button: HTMLButtonElement) {
    const focused = button === document.activeElement;
    const page = document.querySelector('main');
    if (!(await feedback.undo(notice, generateUUID())) || !focused) return;
    requestAnimationFrame(() => {
      if (
        !page?.isConnected ||
        (document.activeElement !== button &&
          document.activeElement !== document.body)
      )
        return;
      const target = [
        taskRowButton(notice.task),
        previousFocus.current,
        document.querySelector<HTMLElement>('[aria-modal="true"]'),
        page.querySelector<HTMLElement>('h1'),
      ].find((element) => element?.isConnected && !element.closest('[inert]'));
      if (!target) return;
      if (target.tagName === 'H1') target.tabIndex = -1;
      target.focus({ preventScroll: true });
    });
  }

  return (
    <Toast
      message={message}
      align="end"
      announce={false}
      truncateMessage
      onDismiss={busy || failure ? undefined : () => feedback.dismiss(notice)}
      onFocus={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        previousFocus.current =
          event.relatedTarget instanceof HTMLElement
            ? event.relatedTarget
            : null;
        setInteracting((state) => ({ ...state, focused: true }));
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setInteracting((state) => ({ ...state, focused: false }));
      }}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch')
          setInteracting((state) => ({ ...state, hovered: true }));
      }}
      onPointerLeave={() =>
        setInteracting((state) => ({ ...state, hovered: false }))
      }
    >
      <Button
        variant="secondary"
        size="compact"
        aria-disabled={busy}
        label={`Undo completion of ${notice.task.title}`}
        onClick={(event) => void undo(event.currentTarget)}
      >
        Undo
      </Button>
    </Toast>
  );
}
