import { useEffect, useState } from 'react';
import type { Task } from '@tidynotebook/core';

/** How long the page states a change that moved a task out of sight. */
export const changeNoticeMs = 5000;

export type ChangeUndo = {
  /**
   * The name of the action for a screen reader. It has the word on the button,
   * because voice control finds the button by that word.
   */
  readonly label: `Undo ${string}`;
  /** The task that gets the focus after the undo. */
  readonly task?: Task | undefined;
  /** Answers false when the change could not be undone. */
  readonly run: () => Promise<boolean>;
};
export type ChangeNotice = {
  readonly text: string;
  readonly undo?: ChangeUndo;
};

export type ChangeNotices = ReturnType<typeof useChangeNotice>;

/**
 * The message about the last change. Each new message gets its full time. A
 * message with an undo closes itself, because a person can hold it open.
 */
export function useChangeNotice(onShow: () => void) {
  const [notice, setNotice] = useState<ChangeNotice | null>(null);
  useEffect(() => {
    if (!notice || notice.undo) return;
    const timeout = window.setTimeout(() => setNotice(null), changeNoticeMs);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  return {
    notice,
    show: (text: string, undo?: ChangeUndo) => {
      onShow();
      setNotice({ text, ...(undo && { undo }) });
    },
    dismiss: (shown = notice) =>
      setNotice((current) => (current === shown ? null : current)),
  };
}
