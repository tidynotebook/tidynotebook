import { useEffect, useMemo, useState, type RefObject } from 'react';
import { Toast } from '@tidynotebook/ui';
import { useLocation } from 'react-router';
import { EditorView, outlineOf } from '@tidynotebook/editor';
import { headingLinkPosition, headingLinks } from '../../lib/heading-link.ts';
import { noteAddress } from '../../lib/copy-link.ts';
import { copyNoticeMs } from '../../lib/copy-note.ts';
import type { PaletteAction } from '../../lib/palette-items.ts';
import { copyText } from '../../platform.ts';
import { useActiveNote } from './active-note.tsx';

export function HeadingLinkTarget() {
  const { view } = useActiveNote();
  const { hash, key } = useLocation();

  useEffect(() => {
    if (view === null || !hash.startsWith('#heading-')) return;
    const position = headingLinkPosition(hash, outlineOf(view.state));
    if (position !== null)
      view.dispatch({
        effects: EditorView.scrollIntoView(position, { y: 'start' }),
      });
  }, [view, hash, key]);

  return null;
}

export function useHeadingLinks(
  viewRef: RefObject<EditorView | null>,
  workspaceId: string,
  fileId: string,
) {
  const [notice, setNotice] = useState<{ message: string } | null>(null);
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(() => setNotice(null), copyNoticeMs);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const action = useMemo<PaletteAction>(
    () => ({
      id: 'copy-heading-link',
      label: 'Copy link to a heading',
      keywords: 'outline section anchor clipboard',
      icon: 'copy-link',
      pick: {
        placeholder: 'Find a heading',
        choices: () => {
          const state = viewRef.current?.state;
          return {
            status: 'ready',
            choices: state
              ? headingLinks(outlineOf(state)).map(({ heading, fragment }) => ({
                  id: fragment,
                  label: heading.text,
                  detail:
                    'Line ' + String(state.doc.lineAt(heading.from).number),
                }))
              : [],
            notice: null,
          };
        },
        empty: {
          title: 'No headings',
          description: 'Add a heading to the note to copy a link to it.',
          action: null,
        },
        noMatch: 'No heading matches.',
        choose: (fragment) => {
          const address = noteAddress(
            window.location.origin,
            workspaceId,
            fileId,
          );
          void copyText(address + fragment).then((copied) => {
            setNotice({
              message: copied
                ? 'The heading link is on the clipboard.'
                : 'This browser could not copy the heading link.',
            });
          });
        },
      },
    }),
    [viewRef, workspaceId, fileId],
  );
  return {
    action,
    toast:
      notice === null ? null : (
        <Toast message={notice.message} onDismiss={() => setNotice(null)} />
      ),
  };
}
