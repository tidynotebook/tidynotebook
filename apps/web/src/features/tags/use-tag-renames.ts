import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { tagKey } from '@tidynotebook/markdown';
import type { TagRename } from '@tidynotebook/api-client';
import { useSession } from '../../app/session.ts';
import { useRequestSync } from '../../app/sync.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import {
  isOpen,
  readAgainIn,
  type RenameAction,
} from '../../lib/tag-rename.ts';
import { tagAddress } from '../../lib/tags.ts';
import { useOnline } from '../editor/use-online.ts';
import { renameRunsOf, type RenamesState } from './tag-rename-runs.ts';

export type TagRenames = RenamesState & {
  readonly online: boolean;
  /** Whether the person can start, complete and undo a rename. */
  readonly mayRename: boolean;
  readonly open: TagRename | undefined;
  readonly start: (
    rename: Pick<TagRename, 'renameId' | 'from' | 'to'>,
  ) => Promise<string | null>;
  readonly run: (rename: TagRename, action: RenameAction) => void;
  readonly settle: () => void;
};

/** The renames of the workspace, and the calls that change them. */
export function useTagRenames(workspaceId: string): TagRenames {
  const accountId = useSession().account?.accountId ?? '';
  const role = useWorkspaceRole(workspaceId);
  const online = useOnline();
  const requestSync = useRequestSync();
  const navigate = useNavigate();
  const runs = useMemo(
    () => renameRunsOf(accountId, workspaceId),
    [accountId, workspaceId],
  );
  const state = useSyncExternalStore(runs.subscribe, runs.state);
  const open = state.renames?.find(isOpen);
  const follows = open !== undefined && state.working === null;

  useEffect(() => {
    if (online) void runs.read();
  }, [online, runs]);
  useEffect(() => {
    if (!online || !follows) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    const plan = (ms: number): void => {
      clearTimeout(timer);
      if (ended || document.hidden) return;
      timer = setTimeout(() => {
        void runs.read().then(() => plan(readAgainIn(runs.state().still)));
      }, ms);
    };
    const onVisibility = (): void => plan(0);
    document.addEventListener('visibilitychange', onVisibility);
    plan(readAgainIn(0));
    return () => {
      ended = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [online, follows, runs]);

  const addressOf = (name: string) => tagAddress(workspaceId, tagKey(name));
  return {
    ...state,
    online,
    mayRename: role !== undefined && role !== 'viewer',
    open,
    start: async (rename) => {
      const problem = await runs.start(rename, requestSync);
      if (problem === null) void navigate(addressOf(rename.to));
      return problem;
    },
    run: (rename, action) =>
      void runs.run(rename.renameId, action, requestSync),
    settle: runs.settle,
  };
}
