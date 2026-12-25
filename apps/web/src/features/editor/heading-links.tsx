import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { EditorView, outlineOf, showHiddenText } from '@tidynotebook/editor';
import { headingLinkPosition } from '../../lib/heading-link.ts';
import { useActiveNote } from './active-note-context.ts';

export function HeadingLinkTarget() {
  const { view } = useActiveNote();
  const { hash, key } = useLocation();

  useEffect(() => {
    if (view === null || !hash.startsWith('#heading-')) return;
    const position = headingLinkPosition(hash, outlineOf(view.state));
    if (position === null) return;
    showHiddenText(view, position);
    view.dispatch({
      effects: EditorView.scrollIntoView(position, { y: 'start' }),
    });
  }, [view, hash, key]);

  return null;
}
