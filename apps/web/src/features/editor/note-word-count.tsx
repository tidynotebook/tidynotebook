import { useMemo, type ReactNode } from 'react';
import { DisclosureRow, MenuInformation } from '@tidynotebook/ui';
import { useActiveNote } from './active-note.tsx';
import {
  useLongNoteMetrics,
  useSelectedWordCount,
} from './long-note-metrics.tsx';
import { wordCount } from './note-metrics.ts';

export function NoteWordCount({
  initialText,
  menu = false,
}: {
  readonly initialText: string;
  readonly menu?: boolean;
}): ReactNode {
  const { view, revision } = useActiveNote();
  const long = useLongNoteMetrics();
  const selected = useSelectedWordCount();
  const total = useMemo(
    () =>
      long === null
        ? wordCount(view === null ? initialText : view.state.doc.toString())
        : long.metrics?.count,
    [view, revision, initialText, long],
  );
  const count = selected === undefined ? total : selected;
  if (count === undefined) return null;
  const line = (
    <p className="text-secondary text-muted" data-note-word-count="">
      {count === null
        ? selected === undefined
          ? 'Word count unavailable'
          : 'Selected word count unavailable'
        : `${count} ${count === 1 ? 'word' : 'words'}${selected === undefined ? '' : ' selected'}`}
    </p>
  );
  return menu ? (
    <MenuInformation className="xl:hidden">{line}</MenuInformation>
  ) : (
    <DisclosureRow>{line}</DisclosureRow>
  );
}
