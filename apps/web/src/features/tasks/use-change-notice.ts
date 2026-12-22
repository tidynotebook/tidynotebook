import { useEffect, useState } from 'react';

/** How long the page states a change that moved a task out of sight. */
export const changeNoticeMs = 5000;

/** The message about the last change. Each new message gets its full time. */
export function useChangeNotice() {
  const [notice, setNotice] = useState<{ readonly text: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), changeNoticeMs);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  return {
    text: notice?.text,
    show: (text: string) => setNotice({ text }),
    dismiss: () => setNotice(null),
  };
}
