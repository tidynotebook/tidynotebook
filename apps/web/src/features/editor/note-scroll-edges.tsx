import { useEffect, type ReactNode } from 'react';
import {
  fixedRegionClasses,
  observeElementScrollEdges,
} from '@tidynotebook/ui';
import { useActiveNote } from './active-note-context.ts';

export function NoteScrollEdges(): ReactNode {
  const { view } = useActiveNote();
  useEffect(
    () =>
      view === null ? undefined : observeElementScrollEdges(view.scrollDOM),
    [view],
  );
  return (
    <div
      aria-hidden="true"
      data-scroll-edge="below"
      className={fixedRegionClasses('bottom')}
    />
  );
}
