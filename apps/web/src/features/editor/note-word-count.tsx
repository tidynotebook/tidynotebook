import { useMemo, type ReactNode } from 'react';
import { DisclosureRow, MenuInformation } from '@tidynotebook/ui';
import { useActiveNote } from './active-note-context.ts';
import {
  useLongNoteMetrics,
  useSelectedWordCount,
} from './long-note-metrics-context.ts';
import { readingTime, readingTimeShown } from '../../lib/reading-time.ts';
import { useViewSwitch } from '../../app/use-view-switch.ts';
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
  const timed = useViewSwitch(readingTimeShown);
  const total = useMemo(
    () =>
      long === null
        ? wordCount(view === null ? initialText : view.state.doc.toString())
        : long.metrics?.count,
    [view, revision, initialText, long],
  );
  const count = selected === undefined ? total : selected;
  // The worker answers after the first draw. The empty row holds its place, so
  // the outline below does not move.
  if (count === undefined)
    return menu ? null : (
      <DisclosureRow>
        <p className="text-secondary" aria-hidden="true">
          {'\u00a0'}
        </p>
      </DisclosureRow>
    );
  const line = (
    <p className="text-secondary text-muted" data-note-word-count="">
      {count === null
        ? selected === undefined
          ? 'Word count unavailable'
          : 'Selected word count unavailable'
        : `${count} ${count === 1 ? 'word' : 'words'}${selected !== undefined ? ' selected' : timed ? readingTime(count) : ''}`}
    </p>
  );
  return menu ? (
    <MenuInformation className="xl:hidden">{line}</MenuInformation>
  ) : (
    <DisclosureRow>{line}</DisclosureRow>
  );
}
