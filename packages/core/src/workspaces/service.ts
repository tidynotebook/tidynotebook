/**
 * Account and workspace use cases.
 *
 * A use case receives a verified actor and a store. It reads the current role
 * inside the same transaction that performs the write, because a role can
 * change between the moment a request arrives and the moment it commits. The
 * workspace transaction holds the same lock as a content write, so a
 * workspace change and a write of one workspace have a defined order.
 *
 * Expected failures are returned as `Result`. `forbidden` covers both a denied
 * permission and a denied rule, so an answer never tells a stranger which
 * workspace or account exists.
 */
import { changedTaskPreferences } from '../tasks/preferences.ts';
import type { Action, Actor, Role } from '../identity/actor.ts';
import { actionsForRole, actsAsApp, authorize } from '../identity/actor.ts';
import type { ControlStanding } from '../identity/controls.ts';
import { fail, ok, type Result } from '../files/model.ts';
import { pageSize } from '../files/read.ts';
import { changedDisplayPreferences } from './read-display-preferences.ts';
import { holdsFamily, settingsOf } from './themes.ts';
import { customIconPart, type WorkspaceIcon } from './icon.ts';
import type {
  AccountOverview,
  AccountOwnStanding,
  AccountSettings,
  AppearanceChoice,
  Preferences,
  PreferencesChange,
  WorkspaceAdminStore,
  WorkspaceBoundary,
  WorkspacePage,
  WorkspaceSummary,
} from './ports.ts';
import { startViews } from './ports.ts';

/**
 * The appearance choices, for a transport that narrows an unknown value.
 */
export const appearanceChoices: readonly AppearanceChoice[] = [
  'system',
  'light',
  'dark',
];

/**
 * The shape a theme family identifier must have.
 *
 * The registry of families is a client concern, so the rule here is only the
 * slug shape and its length. A family the client does not know falls back to
 * the default one when the page paints.
 */
export const themeFamilyPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * The longest theme family identifier the store accepts.
 *
 * The family of an imported theme is `custom-` and a UUID, 43 characters.
 */
export const themeFamilyMaximumLength = 64;

/** True when a value can be stored as a theme family identifier. */
export function isThemeFamilyId(value: string): boolean {
  return (
    value.length <= themeFamilyMaximumLength && themeFamilyPattern.test(value)
  );
}

/**
 * Whether an account that never chose has its spelling checked.
 *
 * The migration that adds the column states the same default, because SQL
 * cannot read this value.
 */
export const defaultSpellCheck = true;

/**
 * Whether an account that never chose allows product analytics. The
 * installation default is off, so this applies only where the operator turns
 * analytics on. The migration that adds the column states the same default.
 */
export const defaultUsageAnalytics = true;

/**
 * Both permission checks of one workspace action.
 *
 * The role comes from storage inside the open transaction. The grants come
 * from the transport that verified the request. Both must permit the action.
 */
function permit(
  actor: Actor,
  workspaceId: string,
  role: Role | null,
  action: Action,
): Result<Role> {
  if (role === null) return fail('forbidden');
  const decision = authorize(actor, workspaceId, role, action);
  return decision.ok ? ok(role) : fail('forbidden');
}

/** One page of the account's workspaces, with its role in each. */
export function listWorkspaces(
  store: WorkspaceAdminStore,
  actor: Actor,
  after: WorkspaceBoundary | null = null,
  limit: number | null = null,
): Promise<Result<WorkspacePage>> {
  const size = pageSize(limit);
  return store.account(actor, async (tx) => {
    const rows = await tx.workspaces(after, size + 1);
    const workspaces = rows.slice(0, size);
    return ok({
      workspaces,
      next: rows.length > size ? (workspaces.at(-1) ?? null) : null,
    });
  });
}

/**
 * Creates a workspace whose creator becomes its owner.
 *
 * Any authenticated account may create a workspace, because the new workspace
 * contains nothing that belongs to another account.
 */
export function createWorkspace(
  store: WorkspaceAdminStore,
  actor: Actor,
  input: { readonly workspaceId: string; readonly name: string },
): Promise<Result<WorkspaceSummary>> {
  return store.account(actor, async (tx) => {
    // The store takes the workspace lock before it creates anything, so the
    // owner membership row is recorded in the same order as every later
    // membership change of that workspace.
    await tx.createWorkspace(input);
    await tx.recordMembershipChange(input.workspaceId, {
      accountId: actor.accountId,
      removed: false,
    });
    return ok({
      workspaceId: input.workspaceId,
      name: input.name,
      role: 'owner' as const,
      personal: false,
    });
  });
}

/** Renames a workspace for its owner or an admin. */
export function updateWorkspace(
  store: WorkspaceAdminStore,
  actor: Actor,
  workspaceId: string,
  name: string,
): Promise<Result<WorkspaceSummary>> {
  return store.workspace(actor, workspaceId, async (tx) => {
    const role = await tx.role();
    const allowed = permit(actor, workspaceId, role, 'write');
    if (!allowed.ok) return fail<WorkspaceSummary>(allowed.error.code);
    if (role !== 'owner' && role !== 'admin')
      return fail<WorkspaceSummary>('forbidden');
    await tx.rename(name);
    const described = await tx.describe();
    return ok({
      workspaceId,
      name,
      role: allowed.value,
      personal: described?.personal ?? false,
      ...customIconPart(described?.icon),
    });
  });
}

/**
 * Stores the custom mark of a workspace for its owner or an admin.
 *
 * The caller passes letters that `normalizeWorkspaceIconText` has accepted. A
 * null member clears that part, so the default shows again.
 */
export function updateWorkspaceIcon(
  store: WorkspaceAdminStore,
  actor: Actor,
  workspaceId: string,
  icon: WorkspaceIcon,
): Promise<Result<WorkspaceSummary>> {
  return store.workspace(actor, workspaceId, async (tx) => {
    const role = await tx.role();
    const allowed = permit(actor, workspaceId, role, 'write');
    if (!allowed.ok) return fail<WorkspaceSummary>(allowed.error.code);
    if (role !== 'owner' && role !== 'admin')
      return fail<WorkspaceSummary>('forbidden');
    await tx.setIcon(icon);
    const described = await tx.describe();
    if (described === null) return fail<WorkspaceSummary>('not_found');
    return ok({
      workspaceId,
      name: described.name,
      role: allowed.value,
      personal: described.personal,
      ...customIconPart(described.icon),
    });
  });
}

/**
 * Deletes a workspace and every record that belongs to it.
 *
 * Only the owner may do this, and an account never deletes the last workspace
 * in which it can write. Its notes and its to-dos need such a workspace, so a
 * workspace that it can only read does not count. The rule is a domain refusal
 * and not a hidden control. The database function also refuses the last
 * workspace of an account, for a caller that does not use this use case.
 *
 * The storage call removes the membership rows, so every session loses its
 * access to the workspace. Attachment bytes on the private volume are
 * reclaimed by the cleanup job that owns them.
 */
export function deleteWorkspace(
  store: WorkspaceAdminStore,
  actor: Actor,
  workspaceId: string,
): Promise<Result<void>> {
  return store.workspace(actor, workspaceId, async (tx) => {
    const role = await tx.role();
    const allowed = permit(actor, workspaceId, role, 'purge');
    if (!allowed.ok) return fail<void>(allowed.error.code);
    if (role !== 'owner') return fail<void>('forbidden');
    if (actsAsApp(actor) && (await tx.hasReadOnlyFolder()))
      return fail<void>('read_only_folder');
    // The count is read here and not before the transaction opened, because
    // this transaction holds the workspace lock. Two tabs that each delete one
    // of the last two workspaces are therefore ordered, and the second one
    // reads the count that the first one left.
    if ((await tx.writableWorkspaceCount()) <= 1)
      return fail<void>('last_workspace');
    // The record of the deletion goes to the account trail, because `destroy`
    // removes every row of this workspace and the actor may have had no other
    // workspace at all.
    await tx.auditAccount({ action: 'workspace.delete' });
    await tx.destroy();
    return ok(undefined);
  });
}

/** The installation role and the storage of the account. */
export function readOwnStanding(
  store: WorkspaceAdminStore,
  actor: Actor,
): Promise<Result<AccountOwnStanding>> {
  return store.account(actor, async (tx) => ok(await tx.standing()));
}

/** The settings, the standing and the consent of the account. */
export function readAccountOverview(
  store: WorkspaceAdminStore,
  actor: Actor,
): Promise<Result<AccountOverview>> {
  return store.account(actor, async (tx) => ok(await tx.overview()));
}

/** The stored settings of the account, with the themes it imported. */
export function readPreferences(
  store: WorkspaceAdminStore,
  actor: Actor,
): Promise<Result<AccountSettings>> {
  return store.account(actor, async (tx) => ok(await settingsOf(tx)));
}

/**
 * Stores the settings that a change names and keeps every other one.
 *
 * The stored value is read inside the same transaction as the write, so two
 * changes of two different settings never undo each other. Every member that
 * the change names is checked before anything is written.
 *
 * `shownAccountId` is the account that the device shows. The session can belong
 * to another one after a sign-in in another tab, and the change is not for it.
 */
export async function updatePreferences(
  store: WorkspaceAdminStore,
  actor: Actor,
  change: PreferencesChange,
  shownAccountId: string = actor.accountId,
): Promise<Result<AccountSettings>> {
  if (shownAccountId !== actor.accountId) return fail('forbidden');
  return store.account(actor, async (tx) => {
    // The lock orders this write after a delete of a theme, so the family
    // read below and the check of an imported theme see the delete.
    await tx.lockSettings();
    const current = await tx.preferences();
    let appearance = current.appearance;
    if (change.appearance !== undefined) {
      const known = appearanceChoices.find(
        (choice) => choice === change.appearance,
      );
      if (known === undefined) return fail<AccountSettings>('forbidden');
      appearance = known;
    }
    let startView = current.startView;
    if (change.startView !== undefined) {
      const known = startViews.find((view) => view === change.startView);
      if (known === undefined) return fail<AccountSettings>('forbidden');
      startView = known;
    }
    const themeFamily = change.themeFamily ?? current.themeFamily;
    if (!isThemeFamilyId(themeFamily) || !(await holdsFamily(tx, themeFamily)))
      return fail<AccountSettings>('forbidden');
    const tasks =
      change.tasks === undefined
        ? current.tasks
        : changedTaskPreferences(current.tasks, change.tasks);
    if (tasks === null) return fail<AccountSettings>('forbidden');
    const display =
      change.display === undefined
        ? current.display
        : changedDisplayPreferences(current.display, change.display);
    if (display === null) return fail<AccountSettings>('forbidden');
    if (
      tasks === current.tasks &&
      display === current.display &&
      appearance === current.appearance &&
      themeFamily === current.themeFamily &&
      startView === current.startView &&
      (change.spellCheck ?? current.spellCheck) === current.spellCheck &&
      (change.usageAnalytics ?? current.usageAnalytics) ===
        current.usageAnalytics
    )
      return ok(await settingsOf(tx));
    const checked: Preferences = {
      tasks,
      appearance,
      themeFamily,
      spellCheck: change.spellCheck ?? current.spellCheck,
      usageAnalytics: change.usageAnalytics ?? current.usageAnalytics,
      startView,
      display,
    };
    if (!(await tx.savePreferences(checked)))
      return fail<AccountSettings>('forbidden');
    return ok(await settingsOf(tx));
  });
}

/**
 * The grants of a browser session.
 *
 * A cookie session carries the full role, so the grants are exactly the
 * actions of the current role in every workspace the account belongs to.
 *
 * A locked account keeps only the workspaces that it owns, for the export of
 * its own notes. The notes of a team belong to the owner of that workspace, so
 * a lock ends the access of a member to them.
 */
export function sessionGrants(
  memberships: readonly { workspaceId: string; role: Role }[],
  standing: ControlStanding,
): readonly { workspaceId: string; actions: readonly Action[] }[] {
  return memberships
    .filter(({ role }) => standing === 'active' || role === 'owner')
    .map((entry) => ({
      workspaceId: entry.workspaceId,
      actions: actionsForRole(entry.role),
    }));
}
