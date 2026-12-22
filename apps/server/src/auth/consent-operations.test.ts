/**
 * The list of the operations before consent against the contract.
 *
 * `packages/core` holds the one list of the operations that a session keeps
 * while its account needs consent, and it imports no contract. This test
 * holds the list to the contract: a name that the contract does not declare
 * fails, and so does an operation that a session reaches, that the list does
 * not name, and that cannot answer `consent_required` at 403. The OAuth
 * consent writes instead answer their declared RFC refusal at 403.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  operations,
  responseMediaTypes,
  responseValidator,
} from '@tidynotebook/api-contract';
import {
  consentPendingKeeps,
  consentPendingOperations,
} from '@tidynotebook/core';
import { ConsentRequiredError, createProblem } from '../plugins/problem.ts';
import { oauthRoutes, oauthCookieWritePaths } from './better-auth.ts';

const refusal = createProblem({
  code: 'consent_required',
  status: 403,
  detail: new ConsentRequiredError().message,
  instance: '/api/notes',
  requestId: 'request-1',
});

/** Whether a session reaches an operation, through the hook or a library. */
function sessionReaches(operation: (typeof operations)[number]): boolean {
  return (
    operation.security.some((requirement) => 'sessionCookie' in requirement) ||
    (operation.protocol !== null &&
      operation.protocol !== 'mcp' &&
      (!oauthRoutes.some((route) => route.path === operation.path) ||
        oauthCookieWritePaths.some((path) => path === operation.path)))
  );
}

await test('every operation that the consent list names is one of the contract', () => {
  for (const id of consentPendingOperations)
    assert.ok(
      operations.some((operation) => operation.id === id),
      `${id} is not an operation of the contract`,
    );
});

await test('every operation that a session loses without consent can answer consent_required at 403', () => {
  const refused = operations.filter(
    (operation) =>
      sessionReaches(operation) && !consentPendingKeeps(operation.id),
  );
  for (const id of [
    'commitChangeset',
    'createApiKey',
    'updateProfile',
    'giveOAuthConsent',
  ])
    assert.ok(
      refused.some((operation) => operation.id === id),
      id,
    );
  for (const operation of refused) {
    if (oauthCookieWritePaths.some((path) => path === operation.path)) {
      const validate = responseValidator(operation.id, 403, 'application/json');
      assert.ok(validate, operation.id);
      assert.equal(validate({ error: 'access_denied' }), true);
      continue;
    }
    assert.deepEqual(
      responseMediaTypes(operation.id, 403),
      ['application/problem+json'],
      `${operation.id} declares no 403, so a session without consent would get a server error`,
    );
    const validate = responseValidator(
      operation.id,
      403,
      'application/problem+json',
    );
    assert.ok(validate, operation.id);
    assert.equal(validate(refusal), true, operation.id);
  }
});

await test('a session keeps what it needs to accept, export and leave', () => {
  for (const id of [
    'getAccount',
    'acceptLegalDocuments',
    'signOut',
    'exportWorkspace',
    'revokeApiKey',
    'removeOwnAccount',
  ])
    assert.ok(consentPendingKeeps(id), id);
  assert.equal(consentPendingKeeps('createApiKey'), false);
});
