/** The deletion notice and its existing guarded restore operation. */
import {
  useCallback,
  lazy,
  Suspense,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  type DeleteNotice,
  DeleteNoticeContext,
  noticeWithout,
  useDeleteNotice,
} from './delete-notice-context.ts';

/**
 * Holds the notice that follows a deletion.
 *
 * The editor announces the deletion and then leaves for the note list, so the
 * notice cannot live in the editor. It lives above both screens, which is what
 * lets the person undo the deletion from the list they land on.
 */
export function DeleteNoticeProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [notice, setNotice] = useState<DeleteNotice | null>(null);
  const dismiss = useCallback((): void => {
    setNotice(null);
  }, []);
  const restored = useCallback((fileId: string): void => {
    setNotice((current) => noticeWithout(current, fileId));
  }, []);
  const value = useMemo(
    () => ({ notice, announce: setNotice, dismiss, restored }),
    [notice, dismiss, restored],
  );
  return (
    <DeleteNoticeContext.Provider value={value}>
      {children}
    </DeleteNoticeContext.Provider>
  );
}

const DeleteToast = lazy(async () => ({
  default: (await import('./delete-toast.tsx')).DeleteToast,
}));

export function DeleteNoticeBar(): ReactNode {
  const { notice, dismiss } = useDeleteNotice();
  return notice === null ? null : (
    <Suspense>
      <DeleteToast notice={notice} dismiss={dismiss} />
    </Suspense>
  );
}
