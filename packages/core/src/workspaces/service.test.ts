/**
 * Rules of the account and workspace use cases.
 *
 * The tests run against an in-memory store, so they check the rules and not a
 * database. No test checks the same rules under the runtime database role.
 */
import { defaultTaskPreferences } from '../tasks/preferences.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor, type Actor, type Role } from '../identity/actor.ts';
import { emptyInstallationSettings } from '../identity/installation-settings.ts';
import {
  acceptLegalDocuments,
  readConsent,
  type ConsentRecord,
  type LegalDocuments,
} from '../identity/legal.ts';
import type {
  AccountTransaction,
  ImportedTheme,
  Preferences,
  WorkspaceAdminStore,
  WorkspaceAdminTransaction,
  WorkspaceSummary,
} from './ports.ts';
import type { WorkspaceIcon } from './icon.ts';
import { remakeWorkspace } from './lost-workspace.ts';
import { defaultDisplayPreferences } from './display-preferences.ts';
import {
  customThemeLimit,
  deleteTheme,
  importedFamilyPrefix,
  importTheme,
} from './themes.ts';
import {
  defaultSpellCheck,
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  sessionGrants,
  isThemeFamilyId,
  readPreferences,
  themeFamilyMaximumLength,
  updatePreferences,
  updateWorkspace,
  updateWorkspaceIcon,
} from './service.ts';

const alice = '11111111-1111-4111-8111-111111111111';
const bob = '22222222-2222-4222-8222-222222222222';
const carol = '33333333-3333-4333-8333-333333333333';
const space = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** Builds a verified actor with every action of the owner in a workspace. */
function actorFor(accountId: string, ...workspaceIds: string[]): Actor {
  const granted = workspaceIds.length === 0 ? [space] : workspaceIds;
  const created = verifyActor(
    accountId,
    granted.map((workspaceId) => ({
      workspaceId,
      actions: ['read', 'history', 'write', 'purge'],
    })),
  );
  if (!created.ok) throw new Error('the test actor was rejected');
  return created.value;
}

/** One workspace of the in-memory store. */
type Space = {
  name: string;
  personal: boolean;
  icon: WorkspaceIcon;
  members: Map<string, Role>;
  changes: { accountId: string; removed: boolean }[];
  destroyed: boolean;
  locked: boolean;
};

/** An in-memory store that records what a use case asked it to do. */
type FakeStore = WorkspaceAdminStore & {
  readonly spaces: Map<string, Space>;
  readonly accountAudit: Map<string, string[]>;
  readonly preferences: Map<string, Preferences>;
  readonly themes: Map<string, ImportedTheme[]>;
  readonly settingsLocks: string[];
  /** The reads of the settings, in order, to prove one snapshot. */
  readonly reads: string[];
  readonly consents: Map<string, ConsentRecord>;
  space(id: string): Space;
  seed(id: string, members: readonly (readonly [string, Role])[]): void;
  memberships(accountId: string): { workspaceId: string; role: Role }[];
};

/** Builds one in-memory store. */
function createFakeStore(): FakeStore {
  const spaces = new Map<string, Space>();
  const deleted = new Set<string>();
  const accountAudit = new Map<string, string[]>();
  const preferences = new Map<string, Preferences>();
  const themes = new Map<string, ImportedTheme[]>();
  const settingsLocks: string[] = [];
  const reads: string[] = [];
  const consents = new Map<string, ConsentRecord>();

  const space = (id: string): Space => {
    const found = spaces.get(id);
    if (found === undefined) throw new Error(`no workspace ${id}`);
    return found;
  };

  const seed = (
    id: string,
    members: readonly (readonly [string, Role])[],
  ): void => {
    spaces.set(id, {
      name: `workspace ${id.slice(0, 4)}`,
      personal: false,
      icon: { text: null, color: null },
      members: new Map(members.map(([account, role]) => [account, role])),
      changes: [],
      destroyed: false,
      locked: false,
    });
  };

  const memberships = (
    accountId: string,
  ): { workspaceId: string; role: Role }[] =>
    [...spaces.entries()].flatMap(([workspaceId, value]) => {
      const role = value.members.get(accountId);
      return role === undefined ? [] : [{ workspaceId, role }];
    });

  const account = <T>(
    actor: Actor,
    run: (tx: AccountTransaction) => Promise<T>,
  ): Promise<T> => {
    const tx: AccountTransaction = {
      connectedApps: () => Promise.resolve([]),
      appChanges: () => Promise.resolve({ changes: [], nextCursor: null }),
      revokeConnectedApp: () => Promise.resolve(false),
      channels: () => {
        throw new Error('Unexpected channel access.');
      },
      apiKeys: () => Promise.resolve([]),
      createApiKey: () => Promise.resolve(null),
      revokeApiKey: () => Promise.resolve(false),
      setProfileName: () => Promise.resolve(),
      workspaces: (): Promise<readonly WorkspaceSummary[]> =>
        Promise.resolve(
          memberships(actor.accountId).map((entry) => ({
            workspaceId: entry.workspaceId,
            name: space(entry.workspaceId).name,
            role: entry.role,
            personal: space(entry.workspaceId).personal,
          })),
        ),
      memberships: () => Promise.resolve(memberships(actor.accountId)),
      standing: () =>
        Promise.resolve({
          role: 'member',
          usedBytes: 0n,
          limitBytes: 1n,
          controls: {
            revision: 1,
            standing: 'active',
            removalAt: null,
            trialEndsAt: null,
            trialState: 'none',
            limitBytes: 1n,
            textLimitBytes: null,
            publishedTransferLimitBytes: null,
            downloadLimitBytes: null,
            memberLimit: null,
            features: { teams: true, collaboration: true },
          },
        }),
      overview: () => Promise.reject(new Error('The test reads no overview.')),
      sessions: () => Promise.resolve([]),
      revokeSession: () => Promise.resolve(false),
      revokeOtherSessions: () => Promise.resolve(0),
      preferences: () =>
        Promise.resolve(
          preferences.get(actor.accountId) ?? {
            appearance: 'system',
            themeFamily: 'tokyo-night',
            tasks: defaultTaskPreferences,
            spellCheck: defaultSpellCheck,
            usageAnalytics: true,
            startView: null,
            display: defaultDisplayPreferences,
          },
        ),
      savePreferences: (value: Preferences) => {
        preferences.set(actor.accountId, value);
        return Promise.resolve(true);
      },
      themes: () => {
        reads.push('themes');
        return Promise.resolve([...(themes.get(actor.accountId) ?? [])]);
      },
      settings: () => {
        reads.push('settings');
        return Promise.resolve({
          ...(preferences.get(actor.accountId) ?? {
            appearance: 'system',
            themeFamily: 'tokyo-night',
            tasks: defaultTaskPreferences,
            spellCheck: defaultSpellCheck,
            usageAnalytics: true,
            startView: null,
            display: defaultDisplayPreferences,
          }),
          themes: [...(themes.get(actor.accountId) ?? [])],
        });
      },
      lockSettings: () => {
        settingsLocks.push(actor.accountId);
        return Promise.resolve();
      },
      addTheme: (theme: ImportedTheme) => {
        themes.set(actor.accountId, [
          ...(themes.get(actor.accountId) ?? []),
          theme,
        ]);
        return Promise.resolve();
      },
      removeTheme: (themeId: string) => {
        const held = themes.get(actor.accountId) ?? [];
        const kept = held.filter((theme) => theme.themeId !== themeId);
        themes.set(actor.accountId, kept);
        return Promise.resolve(kept.length < held.length);
      },
      consent: () => Promise.resolve(consents.get(actor.accountId) ?? null),
      openHandoff: () => Promise.resolve(),
      recordConsent: (versions) => {
        consents.set(actor.accountId, {
          ...versions,
          acceptedAt: '2026-09-27T12:00:00.000Z',
        });
        return Promise.resolve();
      },
      lockConsent: () => Promise.resolve(consents.get(actor.accountId) ?? null),
      installationSettings: () => Promise.resolve(emptyInstallationSettings),
      replaceConsent: (expected, versions) => {
        const held = consents.get(actor.accountId) ?? null;
        if (
          held?.termsVersion !== expected?.termsVersion ||
          held?.privacyVersion !== expected?.privacyVersion
        )
          return Promise.resolve(false);
        consents.set(actor.accountId, {
          ...versions,
          acceptedAt: '2026-09-27T12:00:00.000Z',
        });
        return Promise.resolve(true);
      },
      createWorkspace: (input) => {
        seed(input.workspaceId, [[actor.accountId, 'owner']]);
        space(input.workspaceId).name = input.name;
        space(input.workspaceId).locked = true;
        return Promise.resolve();
      },
      remakeWorkspace: async (input) => {
        const held = spaces.get(input.workspaceId);
        if (held !== undefined)
          return held.members.get(actor.accountId) === 'owner'
            ? 'yours'
            : 'taken';
        if (deleted.has(input.workspaceId)) return 'deleted';
        await tx.createWorkspace(input);
        return 'made';
      },
      workspaceAccess: (workspaceId) =>
        Promise.resolve(
          spaces.get(workspaceId)?.members.has(actor.accountId) === true
            ? 'member'
            : 'unknown',
        ),
      lockWorkspace: (workspaceId: string) => {
        space(workspaceId).locked = true;
        return Promise.resolve();
      },
      recordMembershipChange: (workspaceId: string, input) => {
        space(workspaceId).changes.push(input);
        return Promise.resolve();
      },
    };
    return run(tx);
  };

  const workspace = <T>(
    actor: Actor,
    workspaceId: string,
    run: (tx: WorkspaceAdminTransaction) => Promise<T>,
  ): Promise<T> => {
    const value = space(workspaceId);
    const tx: WorkspaceAdminTransaction = {
      hasReadOnlyFolder: () => Promise.resolve(false),
      describe: () =>
        Promise.resolve({
          name: value.name,
          personal: value.personal,
          icon: value.icon,
        }),
      role: () => Promise.resolve(value.members.get(actor.accountId) ?? null),
      writableWorkspaceCount: () =>
        Promise.resolve(
          memberships(actor.accountId).filter(({ role }) => role !== 'viewer')
            .length,
        ),
      rename: (name: string) => {
        value.name = name;
        return Promise.resolve();
      },
      setIcon: (icon) => {
        value.icon = icon;
        return Promise.resolve();
      },
      destroy: () => {
        value.destroyed = true;
        spaces.delete(workspaceId);
        deleted.add(workspaceId);
        return Promise.resolve();
      },
      auditAccount: (input) => {
        const trail = accountAudit.get(actor.accountId) ?? [];
        trail.push(input.action);
        accountAudit.set(actor.accountId, trail);
        return Promise.resolve();
      },
      recordMembershipChange: (input) => {
        value.changes.push(input);
        return Promise.resolve();
      },
    };
    return run(tx);
  };

  return {
    spaces,
    accountAudit,
    preferences,
    themes,
    settingsLocks,
    reads,
    consents,
    space,
    seed,
    memberships,
    account,
    workspace,
  };
}

await test('an account that is not a member cannot rename a workspace', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  const result = await updateWorkspace(store, actorFor(bob), space, 'renamed');
  assert.equal(result.ok, false);
  assert.equal(result.ok ? '' : result.error.code, 'forbidden');
  assert.equal(store.space(space).name.startsWith('workspace'), true);
});

await test('the owner renames a workspace', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  const result = await updateWorkspace(
    store,
    actorFor(alice),
    space,
    'renamed',
  );
  assert.equal(result.ok, true);
  assert.equal(store.space(space).name, 'renamed');
});

await test('an owner or an admin stores the mark, and an editor cannot', async () => {
  const store = createFakeStore();
  store.seed(space, [
    [alice, 'owner'],
    [bob, 'admin'],
    [carol, 'editor'],
  ]);
  const icon = { text: 'ME', color: 'rose' } as const;
  const denied = await updateWorkspaceIcon(store, actorFor(carol), space, icon);
  assert.equal(denied.ok ? '' : denied.error.code, 'forbidden');
  assert.deepEqual(store.space(space).icon, { text: null, color: null });
  const stored = await updateWorkspaceIcon(store, actorFor(bob), space, icon);
  assert.equal(stored.ok ? stored.value.icon : null, store.space(space).icon);
  assert.deepEqual(store.space(space).icon, icon);
  const cleared = await updateWorkspaceIcon(store, actorFor(alice), space, {
    text: null,
    color: null,
  });
  assert.equal(cleared.ok ? cleared.value.icon : null, undefined);
});

await test('only the owner deletes a workspace', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  store.seed(other, [[alice, 'owner']]);
  const denied = await deleteWorkspace(store, actorFor(bob), space);
  assert.equal(denied.ok, false);
  const allowed = await deleteWorkspace(store, actorFor(alice), space);
  assert.deepEqual(allowed, { ok: true, value: undefined });
  assert.equal(store.spaces.has(space), false);
  // The record of the deletion survives in the account trail, which is not
  // scoped by a workspace, so it is there even when the deleted workspace was
  // the only place the record could have gone.
  assert.deepEqual(store.accountAudit.get(alice), ['workspace.delete']);
});

await test('an account does not delete its last workspace', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  const refused = await deleteWorkspace(store, actorFor(alice), space);
  assert.equal(refused.ok, false);
  assert.equal(refused.ok ? '' : refused.error.code, 'last_workspace');
  assert.equal(store.spaces.has(space), true);
  assert.equal(store.space(space).destroyed, false);
  // The refusal leaves no trail either, because nothing happened.
  assert.equal(store.accountAudit.get(alice), undefined);
});

await test('the last workspace rule counts this account only', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  store.seed(other, [[bob, 'owner']]);
  // Bob holds a second workspace, so two workspaces exist. Alice still holds
  // one, and the rule reads her memberships and not the workspace table.
  const refused = await deleteWorkspace(store, actorFor(alice), space);
  assert.equal(refused.ok, false);
  assert.equal(refused.ok ? '' : refused.error.code, 'last_workspace');
  assert.equal(store.spaces.has(space), true);
});

await test('a workspace that an account can only read does not count', async () => {
  for (const [role, removed] of [
    ['viewer', false],
    ['editor', true],
  ] as const) {
    const store = createFakeStore();
    store.seed(space, [[alice, 'owner']]);
    store.seed(other, [
      [bob, 'owner'],
      [alice, role],
    ]);
    const answer = await deleteWorkspace(
      store,
      actorFor(alice, space, other),
      space,
    );
    assert.equal(
      answer.ok ? 'removed' : answer.error.code,
      removed ? 'removed' : 'last_workspace',
    );
    assert.equal(store.spaces.has(space), !removed);
  }
});

await test('the personal workspace is not protected while another exists', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  store.seed(other, [[alice, 'owner']]);
  store.space(space).personal = true;
  const alsoOther = actorFor(alice, space, other);
  const removed = await deleteWorkspace(store, alsoOther, space);
  assert.equal(removed.ok, true);
  assert.equal(store.spaces.has(space), false);
  const renamed = await updateWorkspace(store, alsoOther, other, 'work');
  assert.equal(renamed.ok, true);
});

await test('an account sees only its own workspaces', async () => {
  const store = createFakeStore();
  store.seed(space, [[alice, 'owner']]);
  store.seed(other, [[bob, 'owner']]);
  const result = await listWorkspaces(store, actorFor(alice));
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.ok ? result.value.workspaces.map((entry) => entry.workspaceId) : [],
    [space],
  );
});

await test('a created workspace has its creator as owner', async () => {
  const store = createFakeStore();
  const created = await createWorkspace(store, actorFor(alice, other), {
    workspaceId: space,
    name: 'notes',
  });
  assert.equal(created.ok, true);
  assert.equal(store.space(space).members.get(alice), 'owner');
  assert.equal(store.space(space).locked, true);
  assert.deepEqual(store.space(space).changes, [
    { accountId: alice, removed: false },
  ]);
});

await test('a lost workspace is made once and records one membership', async () => {
  const store = createFakeStore();
  store.seed(other, [[bob, 'owner']]);
  const ask = (workspaceId: string, name: string) =>
    remakeWorkspace(store, actorFor(alice, other), { workspaceId, name });
  const workspace = {
    workspaceId: space,
    name: 'notes',
    role: 'owner',
    personal: false,
  };
  assert.deepEqual(await ask(space, 'notes'), {
    ok: true,
    value: { made: true, workspace },
  });
  assert.deepEqual(await ask(space, 'other name'), {
    ok: true,
    value: { made: false, workspace },
  });
  assert.equal(store.space(space).changes.length, 1);
  const taken = await ask(other, 'notes');
  assert.equal(taken.ok ? '' : taken.error.code, 'workspace_id_taken');
  assert.deepEqual(store.space(other).changes, []);

  store.seed(carol, [[alice, 'owner']]);
  await deleteWorkspace(store, actorFor(alice, space), space);
  const deleted = await ask(space, 'notes');
  assert.equal(deleted.ok ? '' : deleted.error.code, 'workspace_deleted');
  assert.equal(store.spaces.has(space), false);
});

await test('a workspace that another device deletes meanwhile is told as deleted', async () => {
  const store = createFakeStore();
  const deletes: WorkspaceAdminStore = {
    ...store,
    workspace: (actor, workspaceId, run) =>
      store.workspace(actor, workspaceId, (tx) =>
        run({ ...tx, role: () => Promise.resolve(null) }),
      ),
  };
  const answer = await remakeWorkspace(deletes, actorFor(alice, other), {
    workspaceId: space,
    name: 'notes',
  });
  assert.equal(answer.ok ? '' : answer.error.code, 'workspace_deleted');
});

await test('an appearance outside the union is rejected', async () => {
  const store = createFakeStore();
  const bad = await updatePreferences(store, actorFor(alice), {
    appearance: 'neon',
    themeFamily: 'nord',
  });
  assert.equal(bad.ok, false);
  const good = await updatePreferences(store, actorFor(alice), {
    appearance: 'dark',
    themeFamily: 'nord',
  });
  assert.equal(good.ok, true);
  assert.deepEqual(store.preferences.get(alice), {
    appearance: 'dark',
    themeFamily: 'nord',
    tasks: defaultTaskPreferences,
    spellCheck: true,
    usageAnalytics: true,
    startView: null,
    display: defaultDisplayPreferences,
  });
});

await test('a change for another account than the one of the session is refused', async () => {
  const store = createFakeStore();
  const change = { spellCheck: false };
  const other = await updatePreferences(store, actorFor(alice), change, bob);
  assert.equal(!other.ok && other.error.code, 'forbidden');
  assert.equal(store.preferences.size, 0);
  const own = await updatePreferences(store, actorFor(alice), change, alice);
  assert.equal(own.ok, true);
  assert.equal(store.preferences.get(alice)?.spellCheck, false);
  assert.equal(store.preferences.has(bob), false);
});

await test('a change keeps every setting that it does not name', async () => {
  const store = createFakeStore();
  const off = await updatePreferences(store, actorFor(alice), {
    spellCheck: false,
    usageAnalytics: true,
  });
  assert.equal(off.ok, true);
  assert.deepEqual(store.preferences.get(alice), {
    appearance: 'system',
    themeFamily: 'tokyo-night',
    tasks: defaultTaskPreferences,
    spellCheck: false,
    usageAnalytics: true,
    startView: null,
    display: defaultDisplayPreferences,
  });
  // A theme write that does not know the spell check leaves it off.
  const theme = await updatePreferences(store, actorFor(alice), {
    appearance: 'light',
    themeFamily: 'nord',
  });
  assert.equal(theme.ok, true);
  assert.deepEqual(store.preferences.get(alice), {
    appearance: 'light',
    themeFamily: 'nord',
    tasks: defaultTaskPreferences,
    spellCheck: false,
    usageAnalytics: true,
    startView: null,
    display: defaultDisplayPreferences,
  });
  const on = await updatePreferences(store, actorFor(alice), {
    spellCheck: true,
    usageAnalytics: true,
  });
  assert.equal(on.ok, true);
  assert.deepEqual(store.preferences.get(alice), {
    appearance: 'light',
    themeFamily: 'nord',
    tasks: defaultTaskPreferences,
    spellCheck: true,
    usageAnalytics: true,
    startView: null,
    display: defaultDisplayPreferences,
  });
});

await test('a start view is stored and an unknown one is refused', async () => {
  const store = createFakeStore();
  const bad = await updatePreferences(store, actorFor(alice), {
    startView: 'calendar',
  });
  assert.equal(bad.ok ? '' : bad.error.code, 'forbidden');
  assert.equal(store.preferences.get(alice), undefined);
  const chosen = await updatePreferences(store, actorFor(alice), {
    startView: 'daily-note',
  });
  assert.equal(chosen.ok, true);
  assert.equal(store.preferences.get(alice)?.startView, 'daily-note');
  const theme = await updatePreferences(store, actorFor(alice), {
    appearance: 'dark',
  });
  assert.equal(theme.ok, true);
  assert.equal(store.preferences.get(alice)?.startView, 'daily-note');
});

await test('one display setting is stored and the others keep their value', async () => {
  const store = createFakeStore();
  const bad = await updatePreferences(store, actorFor(alice), {
    display: { textSize: 18, lineWidth: 'huge' },
  });
  assert.equal(bad.ok ? '' : bad.error.code, 'forbidden');
  assert.equal(store.preferences.get(alice), undefined);
  await updatePreferences(store, actorFor(alice), {
    display: { textSize: 18 },
  });
  await updatePreferences(store, actorFor(alice), {
    display: { writingFont: 'serif' },
  });
  // A client that does not know the display settings leaves them out.
  await updatePreferences(store, actorFor(alice), { appearance: 'dark' });
  assert.deepEqual(store.preferences.get(alice)?.display, {
    textSize: 18,
    lineWidth: 'standard',
    writingFont: 'serif',
    accent: 'theme',
    listSpacing: 'standard',
  });
});

await test('a refused member stores no other member', async () => {
  const store = createFakeStore();
  const result = await updatePreferences(store, actorFor(alice), {
    appearance: 'neon',
    spellCheck: false,
    usageAnalytics: true,
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok ? '' : result.error.code, 'forbidden');
  assert.equal(store.preferences.get(alice), undefined);
});

await test('a theme family that is not a slug is rejected', async () => {
  const store = createFakeStore();
  for (const themeFamily of [
    '',
    'Tokyo Night',
    'tokyo_night',
    '-nord',
    'a'.repeat(themeFamilyMaximumLength + 1),
  ]) {
    const result = await updatePreferences(store, actorFor(alice), {
      appearance: 'dark',
      themeFamily,
    });
    assert.equal(result.ok, false, themeFamily);
  }
  assert.equal(store.preferences.get(alice), undefined);
  assert.ok(isThemeFamilyId('rose-pine'));
  assert.ok(isThemeFamilyId('one'));
});

const everyRole = [
  { workspaceId: 'owner', role: 'owner' },
  { workspaceId: 'admin', role: 'admin' },
  { workspaceId: 'editor', role: 'editor' },
  { workspaceId: 'viewer', role: 'viewer' },
] as const;

await test('a locked account keeps only the workspaces that it owns', () => {
  assert.deepEqual(
    sessionGrants(everyRole, 'locked'),
    sessionGrants(everyRole.slice(0, 1), 'active'),
  );
});

await test('session grants follow the current role', () => {
  assert.deepEqual(sessionGrants(everyRole, 'active'), [
    {
      workspaceId: 'owner',
      actions: [
        'read',
        'history',
        'write',
        'purge',
        'publish',
        'manage_members',
      ],
    },
    {
      workspaceId: 'admin',
      actions: [
        'read',
        'history',
        'write',
        'purge',
        'publish',
        'manage_members',
      ],
    },
    { workspaceId: 'editor', actions: ['read', 'history', 'write'] },
    { workspaceId: 'viewer', actions: ['read', 'history'] },
  ]);
});

await test('consent names the current versions and is stored with its time', async () => {
  const store = createFakeStore();
  const actor = actorFor(alice);
  const documents: LegalDocuments = {
    terms: { url: 'https://example.test/terms', version: '2' },
    privacy: { url: 'https://example.test/privacy', version: '5' },
  };
  let shown: LegalDocuments = documents;
  const current = () => Promise.resolve(shown);
  assert.deepEqual(await readConsent(store, actor), { ok: true, value: null });
  // A page that showed an older version records nothing.
  assert.deepEqual(
    await acceptLegalDocuments(store, actor, current, {
      termsVersion: '1',
      privacyVersion: '5',
    }),
    { ok: false, error: { code: 'consent_required', fileIds: [] } },
  );
  assert.deepEqual(
    await acceptLegalDocuments(store, actor, () => Promise.resolve(null), {
      termsVersion: '2',
      privacyVersion: '5',
    }),
    { ok: false, error: { code: 'consent_required', fileIds: [] } },
  );
  assert.equal(store.consents.size, 0);
  assert.deepEqual(
    await acceptLegalDocuments(store, actor, current, {
      termsVersion: '2',
      privacyVersion: '5',
    }),
    { ok: true, value: undefined },
  );
  assert.deepEqual(await readConsent(store, actor), {
    ok: true,
    value: {
      termsVersion: '2',
      privacyVersion: '5',
      acceptedAt: '2026-09-27T12:00:00.000Z',
    },
  });
  // An accept of the older version that reaches the store after a new
  // version was accepted keeps the newer consent.
  shown = { ...documents, terms: { ...documents.terms, version: '3' } };
  assert.deepEqual(
    await acceptLegalDocuments(store, actor, current, {
      termsVersion: '3',
      privacyVersion: '5',
    }),
    { ok: true, value: undefined },
  );
  assert.deepEqual(
    await acceptLegalDocuments(store, actor, current, {
      termsVersion: '2',
      privacyVersion: '5',
    }),
    { ok: false, error: { code: 'consent_required', fileIds: [] } },
  );
  assert.equal(store.consents.get(alice)?.termsVersion, '3');
});

await test('an accept replaces only the consent that its lock read', async () => {
  const documents: LegalDocuments = {
    terms: { url: 'https://example.test/terms', version: '2' },
    privacy: { url: 'https://example.test/privacy', version: '5' },
  };
  const given = { termsVersion: '2', privacyVersion: '5' };
  const store = createFakeStore();
  // Another accept changes the consent between the lock and the write.
  const raced: WorkspaceAdminStore = {
    ...store,
    account: (actor, run) =>
      store.account(actor, (tx) =>
        run({ ...tx, replaceConsent: () => Promise.resolve(false) }),
      ),
  };
  assert.deepEqual(
    await acceptLegalDocuments(
      raced,
      actorFor(alice),
      () => Promise.resolve(documents),
      given,
    ),
    { ok: false, error: { code: 'consent_required', fileIds: [] } },
  );
});

await test('the second of two first accepts succeeds when the first stored the same versions', async () => {
  const documents: LegalDocuments = {
    terms: { url: 'https://example.test/terms', version: '2' },
    privacy: { url: 'https://example.test/privacy', version: '5' },
  };
  const given = { termsVersion: '2', privacyVersion: '5' };
  const store = createFakeStore();
  // The insert of this accept loses to another accept of the same versions.
  const raced: WorkspaceAdminStore = {
    ...store,
    account: (actor, run) =>
      store.account(actor, (tx) =>
        run({
          ...tx,
          replaceConsent: () => Promise.resolve(false),
          consent: () =>
            Promise.resolve({ ...given, acceptedAt: '2026-09-27T12:00:00Z' }),
        }),
      ),
  };
  assert.deepEqual(
    await acceptLegalDocuments(
      raced,
      actorFor(alice),
      () => Promise.resolve(documents),
      given,
    ),
    { ok: true, value: undefined },
  );
});

/** One palette of hex colours, as the contract lets through. */
const palette = {
  tokens: { background: '#ffffff', text: '#111111' },
  syntax: { keyword: '#0033aa' },
};

const themeIds = Array.from(
  { length: customThemeLimit + 1 },
  (_, index) => `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, '0')}`,
);

await test('an imported theme is kept and read back with the settings', async () => {
  const store = createFakeStore();
  const result = await importTheme(
    store,
    actorFor(alice),
    { name: '  Harbour  ', light: palette, dark: null },
    themeIds[0] ?? '',
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value.themes, [
    { themeId: themeIds[0], name: 'Harbour', light: palette, dark: null },
  ]);
  // The count is read under the lock of the settings of the account.
  assert.deepEqual(store.settingsLocks, [alice]);
  assert.equal(store.themes.get(bob), undefined);
});

await test('a theme with no name, no palette or a colour that is not hex is refused', async () => {
  const store = createFakeStore();
  const refused = [
    { name: '   ', light: palette, dark: null },
    { name: 'Empty', light: null, dark: null },
    {
      name: 'Named colour',
      light: { ...palette, tokens: { background: 'white' } },
      dark: null,
    },
    { name: 'No colours', light: { tokens: {}, syntax: {} }, dark: null },
  ];
  for (const input of refused) {
    const result = await importTheme(
      store,
      actorFor(alice),
      input,
      themeIds[0] ?? '',
    );
    assert.deepEqual(result, {
      ok: false,
      error: { code: 'forbidden', fileIds: [] },
    });
  }
  assert.equal(store.themes.get(alice), undefined);
});

await test('an account keeps no more themes than the limit', async () => {
  const store = createFakeStore();
  for (const themeId of themeIds.slice(0, customThemeLimit)) {
    const kept = await importTheme(
      store,
      actorFor(alice),
      { name: 'One', light: palette, dark: null },
      themeId,
    );
    assert.equal(kept.ok, true);
  }
  const over = await importTheme(
    store,
    actorFor(alice),
    { name: 'One more', light: palette, dark: null },
    themeIds[customThemeLimit] ?? '',
  );
  assert.deepEqual(over, {
    ok: false,
    error: { code: 'theme_limit', fileIds: [] },
  });
  assert.equal(store.themes.get(alice)?.length, customThemeLimit);
});

await test('a deleted theme leaves the settings, and an unknown one is not found', async () => {
  const store = createFakeStore();
  await importTheme(
    store,
    actorFor(alice),
    { name: 'Harbour', light: null, dark: palette },
    themeIds[0] ?? '',
  );
  const missing = await deleteTheme(store, actorFor(bob), themeIds[0] ?? '');
  assert.deepEqual(missing, {
    ok: false,
    error: { code: 'not_found', fileIds: [] },
  });
  const removed = await deleteTheme(store, actorFor(alice), themeIds[0] ?? '');
  assert.equal(removed.ok, true);
  if (removed.ok) assert.deepEqual(removed.value.themes, []);
});

await test('the family of an imported theme is a stored family', () => {
  assert.equal(isThemeFamilyId(`custom-${themeIds[0] ?? ''}`), true);
});

await test('a setting names an imported theme only while the account holds it', async () => {
  // A device that did not see a delete must not name the removed theme
  // again, so the check reads the themes under the settings lock.
  const store = createFakeStore();
  const themeId = themeIds[0] ?? '';
  const family = `${importedFamilyPrefix}${themeId}`;
  await importTheme(
    store,
    actorFor(alice),
    { name: 'Harbour', light: null, dark: palette },
    themeId,
  );
  store.settingsLocks.length = 0;
  const chosen = await updatePreferences(store, actorFor(alice), {
    themeFamily: family,
  });
  assert.equal(chosen.ok, true);
  assert.deepEqual(store.settingsLocks, [alice]);
  await deleteTheme(store, actorFor(alice), themeId);
  store.preferences.set(alice, {
    appearance: 'system',
    themeFamily: 'default',
    tasks: defaultTaskPreferences,
    spellCheck: true,
    usageAnalytics: true,
    startView: null,
    display: defaultDisplayPreferences,
  });
  const stale = await updatePreferences(store, actorFor(alice), {
    appearance: 'dark',
    themeFamily: family,
  });
  assert.deepEqual(stale, {
    ok: false,
    error: { code: 'forbidden', fileIds: [] },
  });
  assert.equal(store.preferences.get(alice)?.themeFamily, 'default');
  // Another account cannot name the theme of the first one either.
  const other = await updatePreferences(store, actorFor(bob), {
    themeFamily: `${importedFamilyPrefix}${themeIds[1] ?? ''}`,
  });
  assert.equal(other.ok, false);
  // A registry family stays an opaque slug that the client resolves.
  const registry = await updatePreferences(store, actorFor(alice), {
    themeFamily: 'nord',
  });
  assert.equal(registry.ok, true);
});

await test('the settings and the themes come from one read', async () => {
  // Two reads under READ COMMITTED can see a delete between them, so the
  // answer would name a removed theme. One read is one snapshot.
  const store = createFakeStore();
  const read = await readPreferences(store, actorFor(alice));
  assert.equal(read.ok, true);
  assert.deepEqual(store.reads, ['settings']);
});
