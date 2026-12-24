/** The list of the open palette, with the searches that fill it. */
import { useMemo } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { emptyFilterHint, filterChoices } from '../lib/palette-filters.ts';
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
  const { notes, workspaceId } = list;
  const query = inStep ? '' : list.query;
  const content = useContentHits(query, store, accountId, workspaceId, notes);
  const signals = useDeviceNotes(notes, store, accountId, workspaceId);
  const tags = useTagsToType(query, store, accountId, workspaceId);
  const { rows, build } = usePaletteRows({
    ...list,
    hits: content.hits,
    tags,
    signals,
  });
  const filterHint = useMemo(
    () => emptyFilterHint(query, filterChoices(query, notes, tags)),
    [query, notes, tags],
  );
  return { rows, build, content, filterHint };
}
