import type { LocalStore } from '@tidynotebook/sync';
import { dayNotesOf } from '../../lib/second-day-notes.ts';
import { parkedSaves } from '../../lib/parked-saves.ts';
import { retryParked, type ParkedPlace } from './parked-actions.ts';

/**
 * Sends the notes of a day again that an earlier release parked because the
 * day had a note already. The sync then gives them a free name.
 */
export async function retryDayNotes(
  place: ParkedPlace & {
    readonly store: Pick<LocalStore, 'readCachedNote' | 'recover'>;
  },
  mayWrite: () => Promise<boolean>,
): Promise<void> {
  const { store, accountId, workspaceId } = place;
  const { isDayPath } = dayNotesOf(store, accountId, workspaceId);
  const parked = parkedSaves(
    (await store.recover(accountId, workspaceId)).filter(
      ({ code, path }) => code === 'path_conflict' && isDayPath(path),
    ),
  );
  for (const save of parked)
    if (save.mutationId !== null && (await mayWrite()))
      await retryParked(place, save);
}
