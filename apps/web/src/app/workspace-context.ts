import type { WorkspaceRecoveryNotice } from '../lib/workspace-recovery.ts';
import { createContext } from 'react';
import type { Workspace } from '@tidynotebook/api-client';

/** Where the workspaces of this account stand. */
export type WorkspaceState =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'ready';
      /**
       * The workspace this device chose.
       *
       * It is where the root address goes, and nothing else. The workspace a
       * screen is showing is the one in its address.
       */
      readonly workspaceId: string;
      /** Every workspace of the account, as the switcher lists them. */
      readonly workspaces: readonly Workspace[];
      /**
       * How many times this list has been settled.
       *
       * A caller that asks for the list again has to know whether the answer
       * it is reading arrived before or after its question. Comparing this
       * number is exact, where comparing the contents is a guess.
       */
      readonly revision: number;
      /** The revision of the last successful server list, not a cache read. */
      readonly serverRevision: number;
      /** A failed refresh can keep known workspaces usable. */
      readonly failure: string | null;
    };

/** The workspaces of the account and the ways the list changes. */
export type WorkspaceValue = {
  readonly state: WorkspaceState;
  readonly recoveryNotice?: WorkspaceRecoveryNotice | null | undefined;
  readonly dismissRecoveryNotice?: (() => void) | undefined;
  /** Says where the app put text that has no place any more. */
  readonly showRecoveryNotice?:
    ((notice: WorkspaceRecoveryNotice) => void) | undefined;
  /** Asks the server for the list again. */
  readonly reload: () => void;
  /**
   * Records one workspace of the account as the choice of this device.
   *
   * The address is the one thing that says which workspace is open, so this
   * is called from exactly one place: the membership check that every
   * workspace route passes through. A screen that wants another workspace
   * navigates to it and the address does the rest. Two writers of this fact
   * would race, and one of them would win by accident.
   *
   * A workspace the account does not hold is ignored, so a stale address
   * cannot move the choice.
   */
  readonly remember: (workspaceId: string) => void;
  /**
   * Takes a workspace that the server has just created into the list.
   *
   * The create operation answers with the whole workspace, so throwing that
   * answer away and asking for the list again would only make the caller wait
   * for something it already holds, and would leave a window in which the
   * address names a workspace this device does not know. The list is a cache
   * of a server fact, and this is that fact.
   */
  readonly adopt: (workspace: Workspace) => void;
  /** Drops a workspace that the server has just deleted, for the same reason. */
  readonly forget: (workspaceId: string) => void;
};

export const WorkspaceContext = createContext<WorkspaceValue>({
  state: { status: 'loading' },
  reload: () => {},
  remember: () => {},
  adopt: () => {},
  forget: () => {},
});
