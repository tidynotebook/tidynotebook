/**
 * The card of a linked note, beside the link that a person rests on.
 *
 * It reads the text from this device only, so it answers with no connection
 * and a pointer on a link sends no read of a note to the server.
 */
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LinkPreviewRequest, LinkTarget } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';
import {
  Inset,
  LoadingState,
  Popover,
  rowClassName,
  useCloseOnBack,
} from '@tidynotebook/ui';
import {
  keyEndsPreview,
  onLinkOrCard,
  previewSource,
} from '../../lib/link-preview.ts';
import {
  linkedNote,
  missingNoteNotice,
  unlistedNoteNotice,
} from '../../lib/note-link.ts';
import { displayNoteName, folderOf } from '../../lib/note-name.ts';
import { useFiles } from '../../shell/files-context.ts';

const NotePreview = lazy(() => import('./note-preview.tsx'));

const cardWidth = 360;

/** How long the pointer can leave the link and the card. */
const leaveMs = 200;

type Props = {
  readonly source: {
    readonly store: LocalStore;
    readonly accountId: string;
    readonly workspaceId: string;
  };
  readonly request: LinkPreviewRequest;
  /** The path of the open note, where a relative link starts. */
  readonly sourcePath: string;
  readonly onOpen: (target: LinkTarget) => void;
  readonly onClose: (returnFocus: boolean) => void;
};

export function LinkPreview(props: Props): ReactNode {
  const { request, sourcePath } = props;
  const { notes } = useFiles();
  const note = useMemo(
    () => linkedNote(request.target, sourcePath, notes),
    [request, sourcePath, notes],
  );
  if (note === null) return null;
  return typeof note === 'string' ? (
    <Card
      key={note}
      {...props}
      note={null}
      notice={note === 'missing' ? missingNoteNotice : unlistedNoteNotice}
    />
  ) : (
    <Card key={note.fileId} {...props} note={note} notice="" />
  );
}

/** Closes the card when the person goes on: away, along, or to the text. */
function useCardEnd(
  id: string,
  { element, by }: LinkPreviewRequest,
  onClose: Props['onClose'],
): void {
  const close = useEffectEvent(onClose);
  useCloseOnBack(true, () => onClose(by === 'key'));
  useEffect(() => {
    const events = new AbortController();
    const { signal } = events;
    const card = (): HTMLElement | null => document.getElementById(id);
    let leaving: number | undefined;
    const drawn = new ResizeObserver(() => {
      if (!element.isConnected) close(by === 'key');
    });
    drawn.observe(element);
    window.addEventListener('blur', () => by === 'pointer' && close(false), {
      signal,
    });
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          close(by === 'key');
        } else if (by !== 'key' && keyEndsPreview(event)) close(false);
      },
      { signal, capture: true },
    );
    document.addEventListener(
      'scroll',
      (event) => {
        if (event.target instanceof Node && !card()?.contains(event.target))
          close(by === 'key');
      },
      { signal, capture: true },
    );
    if (by === 'pointer')
      document.addEventListener(
        'pointermove',
        ({ clientX: x, clientY: y }) => {
          const box = card()?.getBoundingClientRect();
          const on =
            box !== undefined &&
            onLinkOrCard(element.getBoundingClientRect(), box, { x, y });
          if (on) {
            window.clearTimeout(leaving);
            leaving = undefined;
          } else leaving ??= window.setTimeout(() => close(false), leaveMs);
        },
        { signal, passive: true },
      );
    return () => {
      events.abort();
      drawn.disconnect();
      window.clearTimeout(leaving);
    };
  }, [id, element, by]);
}

function Card({
  source,
  request,
  note,
  notice,
  onOpen,
  onClose,
}: Props & {
  readonly note: { readonly fileId: string; readonly path: string } | null;
  /** What the card tells when it has no note. */
  readonly notice: string;
}): ReactNode {
  const { store, accountId, workspaceId } = source;
  const id = useId();
  const anchor = useRef<HTMLElement | null>(request.element);
  anchor.current = request.element;
  useCardEnd(id, request, onClose);
  const fileId = note?.fileId;
  // `null` is a note whose text this device does not hold.
  const [text, setText] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (fileId === undefined) return undefined;
    let active = true;
    void store
      .readCachedNote(accountId, workspaceId, fileId)
      .then((held) => held?.text ?? null)
      .catch(() => null)
      .then((read) => {
        if (active) setText(read);
      });
    return () => {
      active = false;
    };
  }, [store, accountId, workspaceId, fileId]);
  const name = note === null ? '' : displayNoteName(note.path);
  const folder = note === null ? '' : folderOf(note.path);
  return (
    <Popover
      id={id}
      anchor={anchor}
      width={cardWidth}
      label={
        request.by === 'key' ? `Preview of ${name || 'a note'}` : undefined
      }
      onClose={() => onClose(request.by === 'key')}
    >
      {note === null ? (
        <Inset pad={2}>
          <p className="m-0 text-secondary text-muted">{notice}</p>
        </Inset>
      ) : (
        <>
          <button
            type="button"
            className={rowClassName({
              className: 'ui-list-row w-full text-left',
            })}
            onClick={() => {
              onClose(false);
              onOpen(request.target);
            }}
          >
            <span className="min-w-0 flex-1 truncate text-label">{name}</span>
            {folder === '' ? null : (
              <span className="min-w-0 truncate text-secondary text-muted">
                {folder}
              </span>
            )}
          </button>
          <Inset pad={2}>
            {text === undefined ? (
              <LoadingState label="Loading preview" />
            ) : text === null ? (
              <p className="m-0 text-secondary text-muted">
                This note is not on this device yet. Open it to read it.
              </p>
            ) : (
              <Suspense fallback={<LoadingState label="Loading preview" />}>
                <NotePreview
                  store={store}
                  accountId={accountId}
                  workspaceId={workspaceId}
                  path={note.path}
                  text={previewSource(text)}
                  label={`Text of ${name}`}
                  emptyText="This note is empty."
                  failedText="The preview could not be shown. Open the note to read it."
                  plain
                />
              </Suspense>
            )}
          </Inset>
        </>
      )}
    </Popover>
  );
}
