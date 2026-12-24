import { useEffect, useRef, useState } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import type { Task } from '@tidynotebook/core';
import { taskRowElement } from '../../lib/task-completion-selection.ts';

const undoNoticeMs = 8000;

/**
 * A toast with Undo. It stays while the person points at it or has the focus
 * in it, and while `hold` is true.
 */
export function UndoToast({
  message,
  label,
  announce = true,
  busy,
  hold = false,
  task,
  undo,
  dismiss,
}: {
  message: string;
  /** The name of the action for a screen reader. */
  label: `Undo ${string}`;
  announce?: boolean;
  busy: boolean;
  hold?: boolean;
  /** The task that gets the focus after the undo. */
  task: Task | undefined;
  /** Answers whether the change is undone. */
  undo: () => Promise<boolean>;
  dismiss: () => void;
}) {
  const [interacting, setInteracting] = useState({
    focused: false,
    hovered: false,
  });
  const previousFocus = useRef<HTMLElement | null>(null);
  const close = useRef(dismiss);
  useEffect(() => {
    close.current = dismiss;
  });
  useEffect(() => {
    if (busy || hold || interacting.focused || interacting.hovered) return;
    const timer = setTimeout(() => close.current(), undoNoticeMs);
    return () => clearTimeout(timer);
  }, [message, busy, hold, interacting]);

  async function run(button: HTMLButtonElement) {
    const focused = button === document.activeElement;
    const page = document.querySelector('main');
    if (!(await undo()) || !focused) return;
    requestAnimationFrame(() => {
      if (
        !page?.isConnected ||
        (document.activeElement !== button &&
          document.activeElement !== document.body)
      )
        return;
      const target = [
        task && taskRowElement(task),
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
      announce={announce}
      truncateMessage
      onDismiss={busy ? undefined : dismiss}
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
        label={label}
        onClick={(event) => {
          if (!busy) void run(event.currentTarget);
        }}
      >
        Undo
      </Button>
    </Toast>
  );
}
