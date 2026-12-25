import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import type { NoteTagSource } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';
import { createTagChoices, type TagAnswer } from '../../lib/tag-choices.ts';
import { tagAddress } from '../../lib/tags.ts';
import type { DeviceNotes } from '../../shell/device-search.ts';
import {
  deviceNotesOf,
  loadDeviceSearch,
} from '../../shell/device-search-loader.ts';

/** How long the first list waits for a device that still reads its notes. */
const firstReadMs = 1000;

async function readTags(source: DeviceNotes): Promise<TagAnswer> {
  const search = await loadDeviceSearch();
  let stopWaiting = (): void => {};
  const hasNewAnswer = new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, firstReadMs);
    const unsubscribe = search.onDeviceSearchStale(resolve);
    stopWaiting = () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  });
  try {
    await search.prepareDeviceSearch(source);
    let found = await search.deviceTags();
    if (!found.complete) {
      await hasNewAnswer;
      found = await search.deviceTags();
    }
    return {
      choices: found.tags.map(({ name, fileIds }) => ({
        name,
        notes: fileIds.length,
      })),
      complete: found.complete,
    };
  } finally {
    stopWaiting();
  }
}

/** The tags of the workspace for the editor. They come from this device only. */
export function useNoteTags(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
): NoteTagSource {
  const navigate = useNavigate();
  return useMemo(
    () => ({
      choices: createTagChoices(() =>
        readTags(deviceNotesOf(store, accountId, workspaceId)),
      ),
      onOpenTag: (key) => void navigate(tagAddress(workspaceId, key)),
    }),
    [store, accountId, workspaceId, navigate],
  );
}
