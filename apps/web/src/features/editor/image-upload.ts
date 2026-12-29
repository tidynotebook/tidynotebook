/**
 * The pasted, dropped or chosen images of the open note.
 *
 * Each file is read locally first, uploaded through the generated
 * operation, finalized as an immutable attachment revision, and embedded as a
 * relative path. No external URL is ever fetched through the server:
 * importing an external image means the person supplies its bytes here. The
 * upload belongs to `image-queue.ts`, so it goes on after this note closes.
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { insertPlacedText, type EditorView } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';
import { useRequestSync } from '../../app/sync.ts';
import { baseNameOf, displayNoteName } from '../../lib/note-name.ts';
import { imageInsert, imageMarkdown } from './image-place.ts';
import { imageQueue, imageSourceOf, type ImageEditor } from './image-queue.ts';
import type { ImageNote, WaitingImage } from './image-jobs.ts';
import type { ScreenNote } from './screen-note.ts';

const readOnlyProblem = 'You can only read this note.';

/** Settles when the person composes no character in the view, or at `closed`. */
async function composed(
  view: EditorView,
  closed: Promise<void>,
): Promise<void> {
  if (!view.composing) return;
  const { promise, resolve } = Promise.withResolvers<void>();
  // The end of the composition writes its characters after this event.
  const end = (): void => void setTimeout(resolve);
  const events = ['compositionend', 'focusout'] as const;
  for (const event of events) view.dom.addEventListener(event, end);
  await Promise.race([promise, closed]);
  for (const event of events) view.dom.removeEventListener(event, end);
}

/** The images of one open note that are not in it yet. */
export function useImageUpload({
  source: { store, accountId, workspaceId, fileId },
  viewRef,
  pathRef,
  screen,
  readOnly,
  inputBlocked,
}: {
  readonly source: Omit<ImageNote, 'name'> & { readonly store: LocalStore };
  readonly viewRef: RefObject<EditorView | null>;
  readonly pathRef: { readonly current: string };
  readonly screen: ScreenNote;
  readonly readOnly: boolean;
  readonly inputBlocked: boolean;
}): {
  readonly waiting: readonly WaitingImage[];
  /** The attachments of this page, by path, before the list holds them. */
  readonly recentAttachments: ReadonlyMap<string, string>;
  /** Uploads images for the caret, or for a point of the screen. */
  readonly upload: (
    files: readonly File[],
    point?: { readonly x: number; readonly y: number },
  ) => void;
} {
  const { images, recent } = useSyncExternalStore(
    imageQueue.subscribe,
    imageQueue.state,
  );
  const requestSync = useRequestSync();
  const live = useRef(requestSync);
  live.current = requestSync;
  // The role can change while an image waits for a composition.
  const onlyReads = useRef(readOnly);
  onlyReads.current = readOnly;
  const note = useMemo(
    () => ({ accountId, workspaceId, fileId }),
    [accountId, workspaceId, fileId],
  );
  const named = useCallback(
    () => ({ ...note, name: displayNoteName(baseNameOf(pathRef.current)) }),
    [note, pathRef],
  );

  useLayoutEffect(() => imageQueue.show(fileId), [fileId]);
  useLayoutEffect(() => {
    // The store takes the image of a note that waits for its own text.
    if (inputBlocked && !readOnly) return undefined;
    const closed = Promise.withResolvers<void>();
    const insert: ImageEditor['insert'] = async (
      image,
      { place, replaces },
    ) => {
      if (viewRef.current !== null)
        await composed(viewRef.current, closed.promise);
      if (onlyReads.current)
        return { problem: readOnlyProblem, canRetry: true };
      const view = viewRef.current;
      if (view === null || view.state.readOnly) return null;
      const { state } = view;
      const bound = screen.noteRef.current;
      const { offset, text, end } = imageInsert(
        state.doc.toString(),
        place === null ? null : bound.offsetOf(place),
        imageMarkdown(pathRef.current, image),
      );
      const { from, to } = state.selection.main;
      const keepsSelection = to !== offset || to - from !== replaces;
      const at = keepsSelection ? offset : from;
      insertPlacedText(view, { from: at, to: offset, text, end });
      return { place: bound.placeAt(at + end) };
    };
    const close = imageQueue.open(named(), { insert });
    return () => {
      close();
      closed.resolve();
    };
  }, [viewRef, pathRef, screen, named, readOnly, inputBlocked]);

  const upload = useCallback(
    (files: readonly File[], point?: { x: number; y: number }): void => {
      const view = viewRef.current;
      const chosen = files.filter((file) => file.type.startsWith('image/'));
      if (chosen.length === 0 || view === null) return;
      const dropped = point === undefined ? null : view.posAtCoords(point);
      if (dropped !== null) view.dispatch({ selection: { anchor: dropped } });
      const { from, to } = view.state.selection.main;
      imageQueue.add(
        imageSourceOf(store, () => live.current()),
        named(),
        chosen,
        { place: screen.noteRef.current.placeAt(to), replaces: to - from },
      );
    },
    [store, viewRef, screen, named],
  );

  const waiting = useMemo(
    () =>
      images.filter(
        ({ note: other }) =>
          other.fileId === note.fileId &&
          other.workspaceId === note.workspaceId &&
          other.accountId === note.accountId,
      ),
    [images, note],
  );
  return { waiting, recentAttachments: recent, upload };
}
