/**
 * The two guards of a read-only API key, each one without the other.
 *
 * `packages/core` holds the one list of the operations that such a key can use.
 * This file holds the list to the contract, and it holds a second copy, so a
 * longer list is a change in two places that a review sees.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fastify } from 'fastify';
import {
  operations,
  responseMediaTypes,
  type OperationId,
} from '@tidynotebook/api-contract';
import {
  authorize,
  readOnlyKeyKeeps,
  readOnlyKeyOperations,
  verifyActor,
  type Actor,
} from '@tidynotebook/core';
import { ReadOnlyKeyError } from '../plugins/forbidden.ts';
import { classifyError } from '../plugins/problem.ts';
import {
  createIdentityAdapter,
  refuseReadOnlyKey,
  requireActor,
  type ResolvedActor,
} from './actor.ts';
import { newApiKeySecret } from './api-key-secrets.ts';

const reviewed = [
  'countTasks',
  'exportNote',
  'exportWorkspace',
  'getAccount',
  'getAttachmentRevision',
  'getChanges',
  'getDailyNoteSettings',
  'getFile',
  'getRevision',
  'getSnapshotPage',
  'getSnapshotRevisions',
  'getTask',
  'getTemplateSettings',
  'inspectWorkspaceExport',
  'listBacklinks',
  'listCompletions',
  'listFavorites',
  'listFiles',
  'listHistory',
  'listReadOnlyFolders',
  'listTaggedNotes',
  'listTags',
  'listTaskAssignees',
  'listTasks',
  'listWorkspaceChanges',
  'listWorkspaces',
  'searchFiles',
  'startSnapshot',
];

/** The operations that take a key and that a read-only key cannot use. */
const refusedToReadOnly = [
  'abortWorkspaceImport',
  'acceptLegalDocuments',
  'appendToDailyNote',
  'appendToNote',
  'changeFavorites',
  'commitChangeset',
  'completeTask',
  'completeWorkspaceImport',
  'createFile',
  'createPublishedLink',
  'createTask',
  'createWorkspace',
  'deleteFile',
  'deleteTheme',
  'deleteWorkspace',
  'dismissReport',
  'emptyTaskTrash',
  'finalizeAttachment',
  'getInstallation',
  'getLegalDocumentSettings',
  'getMutationReceipt',
  'importTheme',
  'listAccounts',
  'listApiKeys',
  'listConnectedApps',
  'listDeletedFiles',
  'listInvitations',
  'listPublishedLinks',
  'listReports',
  'listSessions',
  'listTagRenameNotes',
  'listTagRenames',
  'mutateTasks',
  'previewPurge',
  'previewTagRename',
  'purgeFiles',
  'purgeTask',
  'removeAccount',
  'removeLegalDocument',
  'removeOwnAccount',
  'reopenTask',
  'restoreFile',
  'restoreRevision',
  'restoreTask',
  'revokeApiKey',
  'revokeConnectedApp',
  'revokeInvitation',
  'revokePublishedLink',
  'revokeSession',
  'sendTestMessage',
  'sendWorkspaceImportPart',
  'startTagRename',
  'startWorkspaceImport',
  'stepTagRename',
  'takeDownReportedLink',
  'trashTask',
  'updateDailyNoteSettings',
  'updateFile',
  'updateInstallation',
  'updateLegalDocument',
  'updatePreferences',
  'updateProfile',
  'updateTask',
  'updateTemplateSettings',
  'updateWorkspace',
  'updateWorkspaceIcon',
  'uploadAttachment',
];

/** The one operation of the list that is no GET. It stores a read point. */
const storesReadPoint = 'startSnapshot';

const keyOperations = operations.filter((operation) =>
  operation.security.some((requirement) => 'personalApiKey' in requirement),
);
const accountId = '11111111-1111-4111-8111-111111111111';
const workspaceId = '22222222-2222-4222-8222-222222222222';

await test('the list is the reviewed one, and each operation of it only reads', () => {
  assert.deepEqual([...readOnlyKeyOperations].sort(), reviewed);
  for (const id of readOnlyKeyOperations) {
    const operation = keyOperations.find((entry) => entry.id === id);
    assert.ok(operation, `${id} takes no API key`);
    assert.ok(
      ['get', 'head'].includes(operation.method) || id === storesReadPoint,
      `${id} is a ${operation.method}`,
    );
  }
});

await test('each operation that takes a key is in exactly one of the two lists', () => {
  assert.deepEqual(
    keyOperations.map(({ id }) => id).sort(),
    [...reviewed, ...refusedToReadOnly].sort(),
    'Decide if a read-only key can use the new operation, and add it to one list.',
  );
});

await test('an operation that returns work after a restore takes no key at all', () => {
  const ids = keyOperations.map(({ id }) => id);
  for (const id of ['checkVersions', 'returnTasks'] as const) {
    assert.ok(operations.some((operation) => operation.id === id));
    assert.equal(ids.includes(id), false, id);
    assert.equal(readOnlyKeyKeeps(id), false, id);
  }
});

await test('the list alone refuses every other operation, also for a key that could write', () => {
  const verified = verifyActor(accountId, [
    { workspaceId, actions: ['read', 'history', 'write', 'purge', 'publish'] },
  ]);
  assert.ok(verified.ok);
  const withRights: Actor = { ...verified.value, readOnly: true };
  assert.ok(authorize(withRights, workspaceId, 'owner', 'write').ok);
  for (const { id } of keyOperations) {
    if (reviewed.includes(id))
      assert.doesNotThrow(() => refuseReadOnlyKey(withRights, id));
    else
      assert.throws(
        () => refuseReadOnlyKey(withRights, id),
        ReadOnlyKeyError,
        id,
      );
    assert.doesNotThrow(() => refuseReadOnlyKey(verified.value, id));
  }
  assert.throws(() => refuseReadOnlyKey(withRights, 'a new operation'));
});

await test('each operation that takes a key can answer read_only_key', () => {
  const answer = classifyError(new ReadOnlyKeyError());
  assert.equal(answer.status, 403);
  assert.equal(answer.code, 'read_only_key');
  for (const { id } of keyOperations)
    assert.ok(
      responseMediaTypes(id, 403).includes('application/problem+json'),
      `${id} declares no 403`,
    );
});

/** Asks each operation with one key, and says which ones reached a handler. */
async function asked(readOnly: boolean) {
  const actors = new Map<OperationId, ResolvedActor>();
  const refused = new Map<OperationId, unknown>();
  const adapter = createIdentityAdapter({
    auth: {
      api: {
        getSession: () => {
          throw new Error('A key never reads a session.');
        },
      },
    },
    identity: {
      sessionStanding: () => Promise.resolve(null),
      apiKeyIdentity: () =>
        Promise.resolve({
          accountId,
          standing: 'active',
          authUserId: 'user',
          email: 'person@example.com',
          name: 'Person',
          readOnly,
        }),
      accountAccess: () =>
        Promise.resolve({
          memberships: [{ workspaceId, role: 'owner' }],
          consent: null,
        }),
    },
    servedOrigins: [],
  });
  await using app = fastify();
  for (const { id, security } of keyOperations)
    app.post(
      `/${id}`,
      {
        preValidation: async (request) => {
          await adapter.resolver(request, { id, security }).catch((error) => {
            refused.set(id, error);
            throw error;
          });
        },
      },
      async (request) => {
        actors.set(id, requireActor(request));
        return '';
      },
    );
  const authorization = `Bearer ${newApiKeySecret()}`;
  for (const { id } of keyOperations)
    await app.inject({
      method: 'POST',
      url: `/${id}`,
      headers: { authorization },
    });
  return { actors, refused };
}

await test('the server refuses a read-only key before the handler, and no other key', async () => {
  const { actors, refused } = await asked(true);
  assert.deepEqual([...actors.keys()].sort(), reviewed);
  assert.equal(refused.size, keyOperations.length - reviewed.length);
  for (const [id, error] of refused) {
    assert.equal(readOnlyKeyKeeps(id), false);
    assert.ok(error instanceof ReadOnlyKeyError, id);
  }
  const full = await asked(false);
  assert.equal(full.actors.size, keyOperations.length);
  assert.equal(full.refused.size, 0);
});

await test('the actor alone refuses each change, also after an operation passes the list', async () => {
  const { actors } = await asked(true);
  assert.ok(actors.size > 0);
  for (const { actor } of actors.values()) {
    assert.equal(actor.readOnly, true);
    assert.ok(authorize(actor, workspaceId, 'owner', 'read').ok);
    assert.ok(authorize(actor, workspaceId, 'owner', 'history').ok);
    for (const action of [
      'write',
      'purge',
      'publish',
      'manage_members',
    ] as const)
      assert.equal(
        authorize(actor, workspaceId, 'owner', action).ok,
        false,
        action,
      );
  }
});
