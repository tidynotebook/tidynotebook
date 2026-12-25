import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyActor } from './actor.ts';
import {
  listAppChanges,
  listConnectedApps,
  revokeConnectedApp,
  type ConnectedAppRecord,
} from './connected-apps.ts';
import type { WorkspaceAdminStore } from '../workspaces/ports.ts';
const resolved = verifyActor('account', []);
if (!resolved.ok) throw new Error('No test actor');
const actor = resolved.value;
const app: ConnectedAppRecord = {
  grantId: 'grant',
  clientId: 'client',
  clientName: 'My app',
  scopes: ['notes:read'],
  lastUsedAt: null,
};
function fixture(): {
  store: WorkspaceAdminStore;
  held: ConnectedAppRecord[];
  asked: unknown[];
} {
  const asked: unknown[] = [];
  const held: ConnectedAppRecord[] = [];
  const fail = (): never => {
    throw new Error('Not used');
  };
  const store: WorkspaceAdminStore = {
    workspace: fail,
    account: (who, run) => {
      assert.equal(who, actor);
      return run({
        connectedApps: async () => held,
        appChanges: async (grantId, cursor, limit) => {
          asked.push([grantId, cursor, limit]);
          return { changes: [], nextCursor: 'next' };
        },
        revokeConnectedApp: async (id) => {
          const index = held.findIndex((entry) => entry.grantId === id);
          if (index < 0) return false;
          held.splice(index, 1);
          return true;
        },
        channels: fail,
        apiKeys: fail,
        createApiKey: fail,
        revokeApiKey: fail,
        setProfileName: fail,
        sessions: fail,
        revokeSession: fail,
        revokeOtherSessions: fail,
        workspaces: fail,
        memberships: fail,
        preferences: fail,
        standing: fail,
        overview: fail,
        savePreferences: fail,
        themes: fail,
        settings: fail,
        lockSettings: fail,
        addTheme: fail,
        removeTheme: fail,
        consent: fail,
        openHandoff: fail,
        recordConsent: fail,
        lockConsent: fail,
        installationSettings: fail,
        replaceConsent: fail,
        createWorkspace: fail,
        remakeWorkspace: fail,
        workspaceAccess: fail,
        lockWorkspace: fail,
        recordMembershipChange: fail,
      });
    },
  };
  return { store, held, asked };
}

await test('the account lists and revokes only through its bound transaction', async () => {
  const { store, held } = fixture();
  held.push(app);
  assert.deepEqual(await listConnectedApps(store, actor), {
    ok: true,
    value: [app],
  });
  assert.equal((await revokeConnectedApp(store, actor, app.grantId)).ok, true);
  assert.deepEqual(await listConnectedApps(store, actor), {
    ok: true,
    value: [],
  });
  const missing = await revokeConnectedApp(store, actor, app.grantId);
  assert.ok(!missing.ok);
  assert.equal(missing.error.code, 'not_found');
});

await test('the changes of an app need a grant of the account', async () => {
  const { store, held, asked } = fixture();
  const page = { cursor: null, limit: null };
  const refused = await listAppChanges(store, actor, app.grantId, page);
  assert.ok(!refused.ok);
  assert.equal(refused.error.code, 'not_found');
  assert.deepEqual(asked, []);
  held.push(app);
  assert.deepEqual(await listAppChanges(store, actor, app.grantId, page), {
    ok: true,
    value: { clientName: 'My app', changes: [], nextCursor: 'next' },
  });
  assert.deepEqual(asked, [['grant', null, 50]]);
});
