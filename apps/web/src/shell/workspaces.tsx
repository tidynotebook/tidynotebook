import {
  listMyWorkspaceInvites,
  type PendingWorkspaceInvite,
  type Workspace,
} from '@tidynotebook/api-client';
import {
  Button,
  buttonClassName,
  CheckIcon,
  ChevronsUpDownIcon,
  MailIcon,
  Menu,
  Notice,
  UsersIcon,
  type MenuItem,
  type MenuSearch,
  rowClassName,
  SignOutIcon,
} from '@tidynotebook/ui';

/**
 * The workspaces of the account, and the control that moves between them.
 *
 * A workspace is an explicit container that a person chooses. It is the scope
 * that every read of the product already has: the note list, the command
 * palette, the search answer, the backlink panel, the Trash and the published
 * links each answer for one workspace, so two workspaces keep two sets of notes
 * apart without a rule in any of those surfaces.
 *
 * The switcher is the first row of the sidebar, so it reads as the container
 * of everything below it: the mark of the workspace in a small square, the
 * name, and the mark of a control that moves between alternatives. It is a
 * row of the sidebar and not a box of its own. Create workspace is a pinned row
 * of its menu, so it stays in view as the list grows.
 *
 * The rules of which workspace opens live in `lib/workspace-choice.ts`. The
 * state and the browser storage live in `app.tsx`. This module is the screen.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';

import { deleteGlyph } from '../lib/delete-label.ts';
import { useSession } from '../app/session.ts';
import { useWorkspace } from '../app/workspace.ts';
import {
  applicationLaunch,
  opensStartView,
  startPath,
} from '../lib/daily-note.ts';
import { addressInWorkspace, isMemberOf } from '../lib/workspace-choice.ts';
import { actionIcon } from './action-icons.tsx';
import { useDocumentTitle } from './document-title.ts';
import { useOpenSettings } from './open-settings.ts';
import { StartupScreen } from './startup-screen.ts';
import { WorkspaceMark } from './workspace-mark.tsx';

/**
 * The number of workspaces from which the switcher shows a search field.
 *
 * Up to five rows and the pinned actions fit in the menu and in the phone
 * sheet without a scroll, so a field there only adds a step. From six the
 * list scrolls, and typing a few letters is faster than scanning it.
 */
const workspaceSearchThreshold = 6;

const workspaceSearch: MenuSearch = {
  label: 'Search workspaces',
  empty: (query) => `No workspace matches “${query}”.`,
};

function roleName(role: string): string {
  return role.charAt(0).toUpperCase() + role.slice(1);
}

/** Whose workspace it is, for a workspace of another person. */
function sharedBy({ role, ownerName }: Workspace): string | undefined {
  return role === 'owner' || ownerName === undefined
    ? undefined
    : `Shared by ${ownerName}`;
}

/**
 * Sends an address that names no workspace into the chosen workspace.
 *
 * The root address goes to the notes of the workspace this device last
 * opened, and any other path goes to the same path under it, so `/settings` opens the
 * Settings modal inside the frame. This screen has no sidebar and no rail: it is only
 * the step before the frame, while no workspace is known.
 */
export function WorkspaceHome(): ReactNode {
  const { state, reload } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const startView = useSession().account?.preferences.startView;

  useEffect(() => {
    if (state.status !== 'ready') return;
    const start = opensStartView(location);
    void navigate(
      addressInWorkspace(
        state.workspaceId,
        start ? { ...location, pathname: startPath(startView) } : location,
      ),
      {
        state: start ? { applicationStart: applicationLaunch } : null,
        replace: true,
      },
    );
  }, [state, navigate, location, startView]);

  return (
    <WorkspaceStatus
      message={state.status === 'error' ? state.message : null}
      onRetry={reload}
    />
  );
}

/** The loading or retry screen, with no workspace or navigation state. */
function WorkspaceStatus({
  message,
  onRetry,
}: {
  readonly message: string | null;
  readonly onRetry: () => void;
}): ReactNode {
  return message === null ? (
    <StartupScreen />
  ) : (
    <StartupScreen
      problem={{
        title: 'Your workspace did not open',
        description: message,
        actions: <Button onClick={() => onRetry()}>Try again</Button>,
      }}
    />
  );
}

/**
 * The answer to the address of a workspace that the account does not hold.
 *
 * One text covers a workspace of other people, a deleted one and one that
 * never was, so the page does not tell a stranger which workspaces exist.
 */
function NoWorkspaceAccess({ home }: { readonly home: string }): ReactNode {
  const email = useSession().account?.email;
  const title = 'You cannot open this workspace';
  useDocumentTitle(title);
  return (
    <StartupScreen
      problem={{
        title,
        description: `${email ? `You are signed in as ${email}. ` : ''}Ask the person who sent you the link for an invitation, or sign in with another account.`,
        actions: (
          <Link
            className={buttonClassName({ variant: 'primary' })}
            to={`/w/${home}`}
          >
            Go to my notes
          </Link>
        ),
      }}
    />
  );
}

/**
 * Opens the workspace that the address names, when the account holds it.
 *
 * The address is the one thing that says which workspace is open, and this is
 * the one place that records it as the choice of this device. Every other
 * screen navigates and lets this decide.
 *
 * A workspace the list does not hold is not yet a refusal. The list is a cache
 * of a server fact and it goes stale, so the address is worth one question to
 * the server: another device may have made that workspace. The redirect waits
 * for the answer to that question and not merely for the asking, which is what
 * `revision` is for.
 *
 * A workspace that is still unknown after the answer shows the page without
 * access. When this frame had that workspace open, the person left it or lost
 * it now, and goes to the workspace they chose.
 */
export function RequireCurrentWorkspace({
  workspaceId,
  children,
}: {
  readonly workspaceId: string;
  readonly children: ReactNode;
}): ReactNode {
  const { state, remember, reload } = useWorkspace();
  /** The address that was asked about, and the list revision at that moment. */
  const [asked, setAsked] = useState<{
    readonly workspaceId: string;
    readonly revision: number;
  } | null>(null);

  const [opened, setOpened] = useState<string | null>(null);

  const ready = state.status === 'ready';
  const member = ready && isMemberOf(state.workspaces, workspaceId);
  const revision = ready ? state.revision : 0;

  useEffect(() => {
    if (!ready || member) {
      if (member) {
        remember(workspaceId);
        setOpened(workspaceId);
        if (asked !== null) setAsked(null);
      }
      return;
    }
    if (asked?.workspaceId === workspaceId) return;
    setAsked({ workspaceId, revision });
    reload();
  }, [ready, member, workspaceId, revision, asked, remember, reload]);

  if (member) return children;
  if (state.status === 'error')
    return <WorkspaceStatus message={state.message} onRetry={reload} />;
  if (state.status === 'ready' && asked?.workspaceId === workspaceId) {
    // Only a completed server list can exclude a workspace. A failed read
    // may still let a known workspace open from this device's cache.
    if (state.serverRevision > asked.revision)
      return opened === workspaceId ? (
        <Navigate to={`/w/${state.workspaceId}`} replace />
      ) : (
        <NoWorkspaceAccess home={state.workspaceId} />
      );
    if (state.failure !== null)
      return <WorkspaceStatus message={state.failure} onRetry={reload} />;
  }
  return <WorkspaceStatus message={null} onRetry={reload} />;
}

import {
  NewWorkspaceDialog,
  EditWorkspaceDialog,
  DeleteWorkspaceDialog,
  LeaveWorkspaceDialog,
} from './workspace-dialog-entry.tsx';
export { NewWorkspaceDialog, EditWorkspaceDialog, DeleteWorkspaceDialog };

/** The face of the switcher, with a sign on a workspace of another person. */
function OpenWorkspaceName({
  workspace,
  invited,
}: {
  readonly workspace: Workspace;
  readonly invited: boolean;
}): ReactNode {
  return (
    <>
      <WorkspaceMark workspace={workspace} />
      <span className="min-w-0 flex-1 truncate text-label text-strong">
        {workspace.name}
      </span>
      {sharedBy(workspace) === undefined ? null : (
        <span
          className="inline-flex shrink-0 items-center text-muted"
          aria-hidden="true"
        >
          <UsersIcon />
        </span>
      )}
      {!invited ? null : (
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-accent"
        />
      )}
      <span
        className="inline-flex shrink-0 items-center text-muted"
        aria-hidden="true"
      >
        <ChevronsUpDownIcon />
      </span>
    </>
  );
}

/**
 * The workspace switcher of the sidebar.
 *
 * The trigger names the open workspace. The menu lists every workspace of the
 * account and marks the open one, then the actions of that workspace, then the
 * pinned Create workspace row.
 *
 * The dialogs of those actions do not live here. The sidebar is a transformed
 * element, because the drawer slides, and a transform makes its box the
 * containing block of every `position: fixed` descendant. A dialog rendered
 * inside it would be trapped in the width of the sidebar instead of covering
 * the page. So this control raises intent and `frame-dialogs.tsx` owns the dialogs,
 * which is what it already does for the folder and publish dialogs.
 */
export function WorkspaceSwitcher({
  workspaceId,
  onNavigate,
  onCreate,
  onRename,
  onDelete,
}: {
  /**
   * The workspace of the address, which is the one the shell is showing.
   *
   * The trigger names this and not the stored choice, because the address is
   * what every other part of the shell is scoped to. Reading one fact from
   * one place keeps the name and the notes below it in step.
   */
  readonly workspaceId: string;
  /** Closes the navigation drawer after a switch on a narrow viewport. */
  readonly onNavigate: () => void;
  readonly onCreate: () => void;
  readonly onRename: () => void;
  readonly onDelete: () => void;
}): ReactNode {
  const { state, reload, adopt } = useWorkspace();
  const navigate = useNavigate();
  const location = useLocation();
  const [pending, setPending] = useState<
    | readonly [
        invites: PendingWorkspaceInvite[],
        menu: typeof import('./workspace-invites.ts'),
      ]
    | undefined
  >();
  const [invites = [], inviteMenu] = pending ?? [];
  const [problem, setProblem] = useState('');
  const [leaving, setLeaving] = useState(false);
  const openSettings = useOpenSettings();
  const revision = state.status === 'ready' ? state.revision : 0;
  useEffect(() => {
    if (revision === 0) return;
    let active = true;
    void listMyWorkspaceInvites()
      .then(async ({ data }) => {
        if (!active || data === undefined) return;
        if (!data.invitations.length) {
          setPending(undefined);
          return;
        }
        const menu = await import('./workspace-invites.ts');
        if (active) setPending([data.invitations, menu]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [revision]);

  if (state.status !== 'ready') return null;
  const { workspaces } = state;
  const openWorkspace = workspaces.find(
    (workspace) => workspace.workspaceId === workspaceId,
  );
  if (openWorkspace === undefined) return null;

  const shared = sharedBy(openWorkspace);
  const switchTo = (wanted: string): void => {
    if (wanted === workspaceId) return;
    // Only the address moves. The membership check of the route records the
    // choice, so nothing else writes it.
    void navigate(`/w/${wanted}`);
    onNavigate();
  };

  const items: MenuItem[] = workspaces.map((workspace) => ({
    id: workspace.workspaceId,
    label: workspace.name,
    icon: <WorkspaceMark workspace={workspace} />,
    hint: roleName(workspace.role),
    detail: sharedBy(workspace),
    selected: workspace.workspaceId === workspaceId,
    onSelect: () => switchTo(workspace.workspaceId),
  }));

  const answer = (invite: PendingWorkspaceInvite, accept: boolean): void => {
    void inviteMenu
      ?.answerWorkspaceInvite(invite, accept, setProblem)
      .then((result) => {
        if (result === undefined) return;
        setPending(
          (current) =>
            current && [
              current[0].filter(
                (entry) => entry.invitationId !== invite.invitationId,
              ),
              current[1],
            ],
        );
        if (result) {
          adopt(result.workspace);
          void navigate(location, { replace: true, state: result.state });
          onNavigate();
        }
      });
  };

  if (inviteMenu)
    items.push(
      ...inviteMenu.workspaceInviteItems(invites, roleName, answer, {
        mail: <MailIcon />,
        accept: <CheckIcon />,
        decline: <SignOutIcon />,
      }),
    );
  const owns = openWorkspace.role === 'owner';
  const manages = owns || openWorkspace.role === 'admin';
  const hasAnother = workspaces.length > 1;
  const pinned: MenuItem[] = [
    {
      id: 'workspace-members',
      label: manages ? 'Members and invitations' : 'Members',
      icon: <UsersIcon />,
      onSelect: () => {
        openSettings('members');
        onNavigate();
      },
    },
  ];
  if (manages)
    pinned.push({
      id: 'edit-workspace',
      onIntent: () => {
        void EditWorkspaceDialog.preload();
      },
      label: 'Edit workspace',
      icon: actionIcon('rename'),
      onSelect: onRename,
    });
  // The last workspace must stay.
  if (hasAnother)
    pinned.push(
      owns
        ? {
            id: 'delete-workspace',
            onIntent: () => {
              void DeleteWorkspaceDialog.preload();
            },
            label: 'Delete permanently',
            icon: actionIcon(deleteGlyph),
            danger: true,
            onSelect: onDelete,
          }
        : {
            id: 'leave-workspace',
            label: 'Leave workspace',
            icon: <SignOutIcon />,
            danger: true,
            onIntent: () => {
              void LeaveWorkspaceDialog.preload();
            },
            onSelect: () => setLeaving(true),
          },
    );
  pinned.push({
    id: 'new-workspace',
    onIntent: () => {
      void NewWorkspaceDialog.preload();
    },
    label: 'New workspace',
    icon: actionIcon('new-workspace'),
    onSelect: onCreate,
  });

  return (
    <div className="shrink-0">
      {problem === '' ? null : <Notice tone="problem" message={problem} />}
      <LeaveWorkspaceDialog
        open={leaving}
        workspace={openWorkspace}
        onClose={() => setLeaving(false)}
        onLeft={reload}
      />
      <Menu
        label={`Workspace: ${openWorkspace.name}${shared ? `, ${shared}` : ''}${invites.length ? `, ${invites.length} pending invitation${invites.length === 1 ? '' : 's'}` : ''}`}
        sheetTitle="Workspaces"
        tooltip={shared}
        trigger="row"
        items={items}
        pinned={pinned}
        search={
          workspaces.length >= workspaceSearchThreshold
            ? workspaceSearch
            : undefined
        }
        matchTrigger
        triggerClassName={rowClassName({
          inset: false,
          className: 'ui-sidebar-switcher w-full text-left',
        }).replace('ui-tree-row', '')}
      >
        <OpenWorkspaceName
          workspace={openWorkspace}
          invited={invites.length > 0}
        />
      </Menu>
    </div>
  );
}
