import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listWorkspaceInvites,
  listWorkspaceMembers,
  type PendingWorkspaceInvite,
  type WorkspaceMember,
  type WorkspaceSeats,
} from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { useWorkspace } from '../../app/workspace.ts';
import type { ListLoad } from './load-problem.tsx';

type People = {
  readonly members: readonly WorkspaceMember[];
  readonly collaborationEnabled: boolean;
  readonly seats: WorkspaceSeats | null;
  readonly count: number;
  /** Where the next page of members starts, or `null` after the last one. */
  readonly after: string | null;
};

/**
 * The members of a workspace, and its invitations for a person who manages it.
 *
 * Each list is `null` until the server gave it, so the page never counts a list
 * that it did not read. A change of the workspaces reads both again.
 */
export function useWorkspacePeople(
  workspaceId: string,
  manage: boolean,
): {
  readonly people: People | null;
  readonly invites: readonly PendingWorkspaceInvite[] | null;
  readonly load: ListLoad;
  readonly refresh: () => void;
  /** Adds the next page of members. */
  readonly loadMore: () => Promise<void>;
} {
  const { state } = useWorkspace();
  const [people, setPeople] = useState<People | null>(null);
  const [invites, setInvites] = useState<
    readonly PendingWorkspaceInvite[] | null
  >(null);
  const [problem, setProblem] = useState('');
  /** Why the next page of members did not load, or an empty text. */
  const [pageProblem, setPageProblem] = useState('');
  const [revision, setRevision] = useState(0);
  // A page belongs to the list of its read, so a later read drops it.
  const reads = useRef(0);
  const refresh = useCallback(() => {
    setProblem('');
    setPageProblem('');
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    reads.current += 1;
    const run = async (): Promise<void> => {
      const [list, pending] = await Promise.all([
        listWorkspaceMembers({ path: { workspaceId } }),
        manage ? listWorkspaceInvites({ path: { workspaceId } }) : null,
      ]);
      if (!active) return;
      if (list.data !== undefined) {
        setPageProblem('');
        setPeople({
          members: list.data.members,
          collaborationEnabled: list.data.collaborationEnabled,
          seats: list.data.seats,
          count: list.data.memberCount,
          after: list.data.nextAfterAccountId,
        });
      }
      if (pending?.data !== undefined) setInvites(pending.data.invitations);
      const failed = [list, pending].find(
        (result) => result !== null && result.data === undefined,
      );
      setProblem(failed ? problemMessage(failed.error) : '');
    };
    void run().catch(() => {
      if (active) setProblem('Members could not load.');
    });
    return () => {
      active = false;
    };
  }, [manage, revision, workspaceId, state]);

  const loadMore = async (): Promise<void> => {
    if (people === null || people.after === null) return;
    const read = reads.current;
    const { data, error } = await listWorkspaceMembers({
      path: { workspaceId },
      query: { afterAccountId: people.after },
    });
    if (read !== reads.current) return;
    setPageProblem(data === undefined ? problemMessage(error) : '');
    if (data === undefined) return;
    setPeople(
      (current) =>
        current && {
          ...current,
          members: [...current.members, ...data.members],
          after: data.nextAfterAccountId,
        },
    );
  };

  return {
    people,
    invites,
    load: {
      message: problem === '' ? pageProblem : problem,
      waits: people === null,
    },
    refresh,
    loadMore,
  };
}
