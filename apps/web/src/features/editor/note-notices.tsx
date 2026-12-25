import type { ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import {
  Inset,
  Notice,
  Stack,
  noteNoticeColumn,
  noticeStack,
} from '@tidynotebook/ui';
import { ReviewNoticeBar } from '../review/review-notice.tsx';
import { ImageNotices } from './image-notices.tsx';
import type { WaitingImage } from './image-queue.ts';
import { noteNameErrorId } from './note-name-error.ts';

export function NoteNotices({
  store,
  accountId,
  workspaceId,
  fileId,
  linkNotice,
  pathError,
  writeFailure,
  editorNotice,
  images,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly linkNotice: ReactNode;
  readonly pathError: string;
  readonly writeFailure: string | null;
  readonly editorNotice: string;
  readonly images: readonly WaitingImage[];
}): ReactNode {
  const uploading = images.find(({ state }) => state === 'uploading');
  return (
    <div className={`shrink-0 ${noteNoticeColumn}`}>
      <Stack gap={4} padY={4} className={noticeStack}>
        {linkNotice}
        {pathError === '' ? null : (
          <Inset as="div" id={noteNameErrorId(fileId)}>
            <Notice tone="problem" message={pathError} />
          </Inset>
        )}
        {writeFailure === null ? null : (
          <Notice tone="problem" message={writeFailure} />
        )}
        {editorNotice === '' ? null : (
          <Notice tone="problem" message={editorNotice} />
        )}
        {/*
        A save of this device that joined work of another device offers
        Review here, on the note it belongs to.
      */}
        <ReviewNoticeBar
          store={store}
          accountId={accountId}
          workspaceId={workspaceId}
          fileId={fileId}
        />
        {uploading === undefined ? null : (
          <Inset as="p" className="text-secondary text-muted" role="status">
            {`Uploading ${uploading.fileName}.`}
          </Inset>
        )}
        <ImageNotices images={images} inNote />
      </Stack>
    </div>
  );
}
