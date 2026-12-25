import { useMemo } from 'react';
import {
  dailyNeighbours,
  noDailyNeighbours,
  type DailyNeighbours,
} from '../../lib/daily-note.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useDailyNotes } from './daily-notes-context.ts';

/** The daily notes around the open note, or none when it is no daily note. */
export function useDailyNeighbours(fileId: string | null): DailyNeighbours {
  const { notes } = useFiles();
  const { settings } = useDailyNotes();
  const layout = settings.status === 'ready' ? settings.settings : null;
  return useMemo(
    () =>
      fileId === null || layout === null
        ? noDailyNeighbours
        : dailyNeighbours(notes, fileId, layout),
    [notes, fileId, layout],
  );
}
