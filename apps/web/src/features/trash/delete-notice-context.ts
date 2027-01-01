import { createContext, useContext } from 'react';

/** One note that the last deletion removed. */
export type DeleteNoticeItem = {
  readonly fileId: string;
  /** The name of the note, without its storage suffix. */
  readonly name: string;
};

/** The notes that the last deletion removed, while its notice is on screen. */
export type DeleteNotice = {
  readonly workspaceId: string;
  readonly items: readonly DeleteNoticeItem[];
};

/** The notice after one of its notes came back from another place. */
export function noticeWithout(
  notice: DeleteNotice | null,
  fileId: string,
): DeleteNotice | null {
  const items = notice?.items.filter((item) => item.fileId !== fileId) ?? [];
  if (notice === null || items.length === 0) return null;
  return items.length === notice.items.length ? notice : { ...notice, items };
}

/** What the notice after a deletion offers to the screens below. */
type DeleteNoticeValue = {
  readonly notice: DeleteNotice | null;
  /** Announces that notes went to the trash. */
  readonly announce: (notice: DeleteNotice) => void;
  /** Takes the notice off the screen. */
  readonly dismiss: () => void;
  /** Takes one note out of the notice, because another screen restored it. */
  readonly restored: (fileId: string) => void;
};

export const DeleteNoticeContext = createContext<DeleteNoticeValue>({
  notice: null,
  announce: () => {},
  dismiss: () => {},
  restored: () => {},
});

/** Reads the notice that follows a deletion. */
export function useDeleteNotice(): DeleteNoticeValue {
  return useContext(DeleteNoticeContext);
}
