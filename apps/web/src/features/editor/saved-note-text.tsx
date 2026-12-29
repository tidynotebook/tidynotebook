import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import { noteEditorHostClassName } from '@tidynotebook/ui';
import {
  createEditor,
  setEditorRich,
  setEditorTheme,
  type EditorView,
  type LinkTarget,
} from '@tidynotebook/editor';
import { useTheme } from '../../app/theme.ts';
import type { NoteLoadIdentity } from '../../lib/note-load-state.ts';
import { useNoteMemory } from './note-memory.ts';
import { useRichResolvers } from './use-rich-resolvers.ts';

/** The images of a note need the store, which this text does not have. */
const noAttachments: ReadonlyMap<string, string> = new Map();

/**
 * The saved text on the note surface, which a person can only read.
 *
 * The surface is the one of the editor that replaces it, so each line has the
 * same look and the same place in both. It opens and leaves the note at the
 * remembered place, as the editor does.
 */
export function SavedNoteText({
  note,
  path,
  text,
  onOpenLink,
}: {
  readonly note: NoteLoadIdentity;
  readonly path: string;
  readonly text: string;
  readonly onOpenLink: (target: LinkTarget) => void;
}): ReactNode {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  const { resolved: theme } = useTheme();
  const rich = useRichResolvers({ attachmentUrls: noAttachments, pathRef });
  const memory = useNoteMemory(note, path);

  const openView = useEffectEvent((container: HTMLElement) =>
    createEditor(container, text, () => {}, {
      ...memory,
      readOnly: true,
      theme,
      rich,
      navigation: { onOpenLink: (target) => followLink(target) },
    }),
  );
  const followLink = useEffectEvent(onOpenLink);
  useLayoutEffect(() => {
    if (containerRef.current === null) return;
    const view = openView(containerRef.current);
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, [text]);
  useEffect(() => {
    if (viewRef.current !== null) setEditorTheme(viewRef.current, theme);
  }, [theme]);
  useEffect(() => {
    if (viewRef.current !== null) setEditorRich(viewRef.current, rich);
  }, [rich]);

  return <div ref={containerRef} className={noteEditorHostClassName()} />;
}
