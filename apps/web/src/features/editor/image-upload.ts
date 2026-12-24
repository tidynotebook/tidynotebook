/**
 * The upload of a pasted, dropped or chosen picture of the open note.
 *
 * Each file is read locally first, uploaded through the generated
 * operation, finalized as an immutable attachment revision, and embedded as a
 * relative path. No external URL is ever fetched through the server:
 * importing an external image means the person supplies its bytes here. A
 * failure keeps the text and reports one notice.
 */
import { useCallback, useRef, useState, type RefObject } from 'react';
import { insertText, type EditorView } from '@tidynotebook/editor';
import { portableRelativePath } from '@tidynotebook/markdown';
import type { LocalStore } from '@tidynotebook/sync';
import { useRequestSync } from '../../app/sync.ts';
import { imageUploadInterruption } from '../../lib/image-upload-feedback.ts';
import { uploadImage } from './upload-image.ts';

/** What one attachment upload is doing right now. */
export type AttachState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'uploading'; readonly name: string }
  | { readonly kind: 'failed'; readonly message: string };

/** The upload of the pictures of one open note. */
export function useImageUpload({
  store,
  workspaceId,
  viewRef,
  pathRef,
}: {
  readonly store: LocalStore;
  readonly workspaceId: string;
  readonly viewRef: RefObject<EditorView | null>;
  readonly pathRef: { readonly current: string };
}): {
  readonly attachState: AttachState;
  /** The attachments of this open, by path, before the list holds them. */
  readonly recentAttachments: ReadonlyMap<string, string>;
  readonly upload: (files: readonly File[]) => void;
  /** Uploads the files of the last upload again. */
  readonly retry: () => void;
} {
  const [attachState, setAttachState] = useState<AttachState>({ kind: 'idle' });
  const [recentAttachments, setRecentAttachments] = useState<
    ReadonlyMap<string, string>
  >(new Map());
  const lastFilesRef = useRef<readonly File[]>([]);
  const requestSync = useRequestSync();
  const live = useRef({ store, workspaceId });
  live.current = { store, workspaceId };

  const upload = useCallback(
    (files: readonly File[]): void => {
      const images = files.filter((file) => file.type.startsWith('image/'));
      if (images.length === 0) return;
      lastFilesRef.current = images;
      void (async (): Promise<void> => {
        const current = live.current;
        for (const file of images) {
          setAttachState({ kind: 'uploading', name: file.name });
          try {
            const uploaded = await uploadImage(
              current.store,
              current.workspaceId,
              file,
            );
            if ('problem' in uploaded) {
              setAttachState({ kind: 'failed', message: uploaded.problem });
              continue;
            }
            const { name, path, revisionId } = uploaded;
            setRecentAttachments((currentAttachments) =>
              new Map(currentAttachments).set(path, revisionId),
            );
            requestSync();
            const view = viewRef.current;
            if (view !== null)
              insertText(
                view,
                `![${name}](${portableRelativePath(pathRef.current, path)})`,
              );
            setAttachState({ kind: 'idle' });
          } catch {
            const message = imageUploadInterruption();
            setAttachState({ kind: 'failed', message });
          }
        }
      })();
    },
    [requestSync, viewRef, pathRef],
  );

  const retry = useCallback((): void => {
    upload(lastFilesRef.current);
  }, [upload]);

  return { attachState, recentAttachments, upload, retry };
}
