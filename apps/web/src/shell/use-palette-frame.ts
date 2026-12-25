import { useLayoutEffect, useMemo, useRef } from 'react';
import { useParams } from 'react-router';
import type { Workspace } from '@tidynotebook/api-client';
import { usePhonePicker } from '@tidynotebook/ui';
import { useSession } from '../app/session.ts';
import { useTheme } from '../app/theme.ts';
import { useMayPublish } from '../app/workspace.ts';
import { useDailyNeighbours } from '../features/daily-notes/use-daily-neighbours.ts';
import { useNoteActions } from '../features/editor/note-actions-context.ts';
import { useTemplates } from '../features/templates/templates-context.ts';
import { themeChoices } from '../lib/theme-choice.ts';
import { useFavourites } from './favourites-context.ts';
import { useFiles } from './files-context.ts';
import type { PaletteCommands, PaletteFrame } from './palette-actions.ts';

/**
 * What the palette reads from the frame. The value changes only with the data
 * of a row, because the open palette ranks its rows again for a new one.
 */
export function usePaletteFrame(
  {
    workspaceId,
    readOnly,
    folder,
    sidePanel,
  }: Pick<PaletteFrame, 'workspaceId' | 'readOnly' | 'folder' | 'sidePanel'>,
  workspaces: readonly Workspace[],
  newest: PaletteCommands,
): PaletteFrame {
  const { list } = useParams();
  // Completed takes no new task.
  const taskList = list === 'completed' ? undefined : list;
  const { account } = useSession();
  const { notes, loading, limitNotice } = useFiles();
  const { settings: templates } = useTemplates();
  const { choice } = useTheme();
  const note = useNoteActions();
  const { holds } = useFavourites();
  const favourite =
    note !== null && holds([{ kind: 'note', fileId: note.fileId }]);
  const { previous, next } = useDailyNeighbours(note?.fileId ?? null);
  const phone = usePhonePicker();
  const administrator = account?.installationRole === 'administrator';
  const mayPublish = useMayPublish(workspaceId);
  const commands = useRef(newest);
  useLayoutEffect(() => {
    commands.current = newest;
  });
  return useMemo(
    () => ({
      workspaceId,
      taskList,
      readOnly,
      administrator,
      mayPublish,
      folder,
      phone,
      sidePanel,
      themeIcon: themeChoices[choice].icon,
      note,
      favourite,
      days: { previous, next },
      otherWorkspaces: workspaces.filter(
        (entry) => entry.workspaceId !== workspaceId,
      ),
      templates,
      notes: { notes, loading, complete: limitNotice === null },
      commands,
    }),
    [
      workspaceId,
      taskList,
      readOnly,
      administrator,
      mayPublish,
      folder,
      phone,
      sidePanel,
      choice,
      note,
      favourite,
      previous,
      next,
      workspaces,
      templates,
      notes,
      loading,
      limitNotice,
    ],
  );
}
