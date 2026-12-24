/** The list of the open palette, with the searches that fill it. */
import { useMemo } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { useLocalStore } from '../app/store.ts';
import {
  emptyFilterHint,
  filterChoices,
  openFilterHint,
} from '../lib/palette-filters.ts';
import { listMessage, taskStateOf } from '../lib/palette-messages.ts';
import { usePaletteRows } from './use-palette-rows.ts';
import {
  useContentHits,
  useDeviceNotes,
  useTagsToType,
} from './use-palette-search.ts';

export function usePaletteList({
  inStep,
  store,
  accountId,
  ...list
}: Omit<Parameters<typeof usePaletteRows>[0], 'hits' | 'tags' | 'signals'> & {
  readonly inStep: boolean;
  readonly store: LocalStore | null;
  readonly accountId: string | null;
}) {
  const { error: storeError } = useLocalStore();
  const { notes, workspaceId } = list;
  const query = inStep ? '' : list.query;
  const content = useContentHits(query, store, accountId, workspaceId, notes);
  const signals = useDeviceNotes(notes, store, accountId, workspaceId);
  const typedTag = useTagsToType(query, store, accountId, workspaceId, notes);
  const { tags } = typedTag;
  const { rows, build } = usePaletteRows({
    ...list,
    hits: content.hits,
    tags,
    signals,
  });
  const { filterHint, openFilter } = useMemo(() => {
    const choices = filterChoices(query, notes, tags);
    return {
      filterHint: emptyFilterHint(query, choices),
      openFilter: openFilterHint(query, choices),
    };
  }, [query, notes, tags]);
  const pending = content.pending || typedTag.pending;
  const message = pending
    ? ''
    : listMessage({
        openFilter,
        onDevice: content.deviceOnly || content.offline || typedTag.wanted,
        device: typedTag.wanted ? typedTag.device : content.device,
        more: content.more,
      });
  return {
    rows,
    build,
    content: { ...content, pending },
    filterHint,
    message,
    taskState: taskStateOf(list.tasks, storeError !== null),
  };
}
