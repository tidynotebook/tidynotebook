/** The answers of the identity routes while the database is not available. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  DBAdapter,
  DBTransactionAdapter,
} from '@better-auth/core/db/adapter';
import { APIError, isAPIError } from 'better-auth/api';
import { OperationalError } from '@tidynotebook/core';
import {
  isDatabaseTimeout,
  isDatabaseUnavailable,
  operational,
} from '@tidynotebook/storage-server';

export const storageUnavailableCode = 'AUTH_STORAGE_UNAVAILABLE';
export const storageUnavailableMessage =
  'Authentication storage is temporarily unavailable.';

const isDatabaseAway = (error: unknown): boolean =>
  isDatabaseUnavailable(error) || isDatabaseTimeout(error);

/** The database failure behind each error and each answer of this module. */
const failures = new WeakMap<object, unknown>();

function authStorageUnavailable(error: unknown): OperationalError {
  const failure =
    typeof error === 'object' && error !== null
      ? (failures.get(error) ?? error)
      : error;
  // Only this one reduces the failure to fields that hold no stored content.
  const { cause, fault } = isDatabaseAway(failure)
    ? operational(failure)
    : { cause: undefined, fault: null };
  return new OperationalError('unavailable', storageUnavailableMessage, {
    cause,
    fault: fault ?? 'auth_storage_unavailable',
  });
}

export function authStorageFailure(
  error: unknown,
): OperationalError | undefined {
  if (
    isDatabaseAway(error) ||
    (error instanceof Response && error.status === 503) ||
    (isAPIError(error) &&
      error.statusCode === 503 &&
      error.body?.code === storageUnavailableCode)
  )
    return authStorageUnavailable(error);
}

export function rethrowAuthError(error: unknown): never {
  throw authStorageFailure(error) ?? error;
}

/** Whether the database failed to answer a query of the current work. */
type DatabaseWork = { failed: boolean; failure?: unknown };
const databaseWork = new AsyncLocalStorage<DatabaseWork>();

export function recordDatabaseFailure(failure: unknown): void {
  const work = databaseWork.getStore();
  if (work === undefined) return;
  work.failed = true;
  work.failure ??= failure;
}

function rethrowAuthDatabaseFailure(error: unknown): never {
  if (isDatabaseAway(error)) {
    recordDatabaseFailure(error);
    const unavailable = APIError.from('SERVICE_UNAVAILABLE', {
      code: storageUnavailableCode,
      message: storageUnavailableMessage,
    });
    failures.set(unavailable, error);
    throw unavailable;
  }
  throw error;
}

/**
 * Answers 503 to a request with a query that the database did not answer.
 *
 * The library catches some failed queries and goes on. For example, a session
 * that it cannot read becomes no session, and an OAuth client then gets a
 * refusal of a valid credential. So the failure decides the answer here. Only
 * a success or a redirect of a route outside OAuth stays.
 */
export function answerDatabaseFailures<
  Auth extends { handler: (request: Request) => Promise<Response> },
>(auth: Auth, oauthPath: string): Auth {
  const handler = async (request: Request): Promise<Response> => {
    const work: DatabaseWork = { failed: false };
    const oauth = new URL(request.url).pathname.startsWith(oauthPath);
    let response: Response | undefined;
    try {
      response = await databaseWork.run(work, () => auth.handler(request));
    } catch (error) {
      if (!work.failed) throw error;
    }
    if (
      response !== undefined &&
      (!work.failed || (!oauth && response.status < 400))
    )
      return response;
    if (oauth) throw authStorageUnavailable(work.failure);
    const answer = Response.json(
      { code: storageUnavailableCode },
      { status: 503 },
    );
    failures.set(answer, work.failure);
    return answer;
  };
  return { ...auth, handler };
}

/** The failure behind a finished answer of `answerDatabaseFailures`. */
export function answeredFailure(answer: Response): OperationalError | null {
  return failures.has(answer) ? authStorageUnavailable(answer) : null;
}

function preserveAuthDatabaseFailure(
  adapter: DBTransactionAdapter,
): DBTransactionAdapter {
  const guard = <Operation extends (...args: never[]) => Promise<unknown>>(
    operation: Operation,
  ): Operation =>
    new Proxy(operation, {
      async apply(
        target,
        receiver: unknown,
        args: unknown[],
      ): Promise<unknown> {
        try {
          const result: unknown = Reflect.apply(target, receiver, args);
          return await Promise.resolve(result);
        } catch (error) {
          rethrowAuthDatabaseFailure(error);
        }
      },
    });
  return {
    ...adapter,
    create: guard(adapter.create),
    findOne: guard(adapter.findOne),
    findMany: guard(adapter.findMany),
    count: guard(adapter.count),
    update: guard(adapter.update),
    updateMany: guard(adapter.updateMany),
    delete: guard(adapter.delete),
    deleteMany: guard(adapter.deleteMany),
    consumeOne: guard(adapter.consumeOne),
    incrementOne: guard(adapter.incrementOne),
  };
}

/** The identity database of the library, with each outage recorded. */
export function guardAuthDatabase<Options>(
  open: (options: Options) => DBAdapter,
): (options: Options) => DBAdapter {
  return (options) => {
    const adapter = open(options);
    return {
      ...preserveAuthDatabaseFailure(adapter),
      transaction: (run) =>
        adapter
          .transaction((tx) => run(preserveAuthDatabaseFailure(tx)))
          .catch(rethrowAuthDatabaseFailure),
    };
  };
}

/** Runs work of the library that fails when one of its queries failed. */
export async function requireDatabase<Result>(
  run: () => Promise<Result>,
): Promise<Result> {
  const work: DatabaseWork = { failed: false };
  const result = await databaseWork.run(work, run);
  if (work.failed) throw authStorageUnavailable(work.failure);
  return result;
}
