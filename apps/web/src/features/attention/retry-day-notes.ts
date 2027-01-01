import type { LocalStore } from '@tidynotebook/sync';
import { dayNotesOf } from '../../lib/second-day-notes.ts';
import { parkedSaves } from '../../lib/parked-saves.ts';
import { retryParked, type ParkedPlace } from './parked-actions.ts';

/**
 * Sends the notes of a day again that an earlier release parked because the
 * day had a note already. The sync then gives them a free name. It gives none
 * to a note that the server has, so a parked rename waits for the person.
 */
export async function retryDayNotes(
  place: ParkedPlace & {
    readonly store: Pick<LocalStore, 'readCachedNote' | 'recover'>;
  },
  mayWrite: () => Promise<boolean>,
): Promise<void> {
  const { store, accountId, workspaceId } = place;
  const { isDayPath } = dayNotesOf(store, accountId, workspaceId);
  const onServer = new Set(
    (await store.listAcceptedFiles(accountId, workspaceId))
      .filter(({ acceptedHeadRevisionId }) => acceptedHeadRevisionId !== null)
      .map(({ fileId }) => fileId),
  );
  const parked = parkedSaves(
    (await store.recover(accountId, workspaceId)).filter(
      ({ code, fileId, path }) =>
        code === 'path_conflict' && isDayPath(path) && !onServer.has(fileId),
    ),
  );
  for (const save of parked)
    if (save.mutationId !== null && (await mayWrite()))
      await retryParked(place, save);
}
