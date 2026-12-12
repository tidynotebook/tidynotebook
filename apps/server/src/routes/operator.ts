/**
 * Handlers of the operator API (record 0190).
 *
 * A service of the operator reaches these operations with the operator token
 * and no session. The identity hook has checked the token before a handler
 * runs, so a handler maps validated input to one use case of
 * `@tidynotebook/core` and maps the result back.
 */
import type { FastifyRequest } from 'fastify';
import {
  claimOperatorHostedPlanWriter,
  releaseOperatorHostedPlanWriter,
  findOperatorAccount,
  listAccountEvents,
  readOperatorAccount,
  readOperatorHostedPlanWriter,
  readOperatorAccountSeats,
  readOperatorTotals,
  redeemHandoff,
  removeOperatorAccount,
  setOperatorControls,
  setOperatorHostedPlan,
  type OperatorAccountRecord,
  type OperatorStore,
} from '@tidynotebook/core';
import type { Analytics } from '../analytics/recorder.ts';
import { secretDigest } from '../auth/publication-secrets.ts';
import { recordTrialEnded } from '../analytics/trial-end.ts';
import type { ServerConfig } from '../config.ts';
import {
  noContent,
  type HandlerMap,
  type HandlerResult,
} from '../plugins/register.ts';
import { RequestContractError, unwrapDomain } from '../plugins/problem.ts';
import { readProperty } from '../values.ts';
import { controlsBody, controlsChangeOf } from './account-controls.ts';
import { readParameter, readString } from './accounts.ts';

/** Media type of every answer in this module. */
const jsonMediaType = 'application/json';

/** What the operator handlers need. */
export type OperatorDependencies = {
  readonly store: OperatorStore;
  readonly identity: ServerConfig['hostedPlanWriterIdentity'];
  readonly clock: () => Date;
  readonly analytics: Pick<Analytics, 'record' | 'recordBilling'>;
};

/** The public shape of one account for the operator. */
function operatorAccountBody(
  record: OperatorAccountRecord,
): Record<string, unknown> {
  return {
    accountId: record.accountId,
    email: record.email,
    role: record.role,
    state: record.state,
    createdAt: record.createdAt,
    controls: controlsBody(record.controls),
    usage: {
      usedBytes: Number(record.usage.usedBytes),
      textBytes: Number(record.usage.textBytes),
      month: record.usage.month,
      publishedTransferBytes: Number(record.usage.publishedTransferBytes),
      downloadBytes: Number(record.usage.downloadBytes),
    },
  };
}

/** A validated query member that may be left out. */
function queryValue(request: FastifyRequest, key: string): unknown {
  return readProperty(request.query, key);
}

/** One account answer of the operator. */
function accountAnswer(record: OperatorAccountRecord): HandlerResult {
  return {
    status: 200,
    mediaType: jsonMediaType,
    ...(record.hostedPlanControlsSourceRevision === undefined
      ? {}
      : {
          headers: [
            [
              'Tidy-Notebook-Hosted-Plan-Controls-Source-Revision',
              String(record.hostedPlanControlsSourceRevision),
            ],
          ],
        }),
    body: operatorAccountBody(record),
  };
}

/** Builds the operator handlers. */
export function createOperatorHandlers(
  dependencies: OperatorDependencies,
): HandlerMap {
  const { store, clock } = dependencies;
  return {
    findOperatorAccount: async (request): Promise<HandlerResult> => {
      const address = queryValue(request, 'address');
      return accountAnswer(
        unwrapDomain(
          await findOperatorAccount(
            store,
            typeof address === 'string' ? address : '',
            clock(),
          ),
        ),
      );
    },

    readOperatorAccount: async (request): Promise<HandlerResult> =>
      accountAnswer(
        unwrapDomain(
          await readOperatorAccount(
            store,
            readParameter(request, 'accountId'),
            clock(),
          ),
        ),
      ),

    readOperatorAccountSeats: async (request): Promise<HandlerResult> => ({
      status: 200,
      mediaType: jsonMediaType,
      body: unwrapDomain(
        await readOperatorAccountSeats(
          store,
          readParameter(request, 'accountId'),
        ),
      ),
    }),

    setOperatorAccountControls: async (request): Promise<HandlerResult> => {
      const accountId = readParameter(request, 'accountId');
      return accountAnswer(
        unwrapDomain(
          await setOperatorControls(
            store,
            accountId,
            controlsChangeOf(request.body),
            clock(),
            () => {
              recordTrialEnded(dependencies.analytics, accountId, 'operator');
            },
          ),
        ),
      );
    },

    readOperatorHostedPlanWriterCapability:
      async (): Promise<HandlerResult> => ({
        status: 200,
        mediaType: jsonMediaType,
        headers: [['Cache-Control', 'no-store']],
        body: {
          writerFence: 1,
          ...dependencies.identity,
          ...unwrapDomain(await readOperatorHostedPlanWriter(store)),
        },
      }),

    claimOperatorHostedPlanWriter: async (): Promise<HandlerResult> => ({
      status: 200,
      mediaType: jsonMediaType,
      body: unwrapDomain(await claimOperatorHostedPlanWriter(store)),
    }),

    releaseOperatorHostedPlanWriter: async (
      request,
    ): Promise<HandlerResult> => {
      const writerEpoch = readProperty(request.body, 'writerEpoch');
      if (typeof writerEpoch !== 'number')
        throw new RequestContractError('body', [
          { path: '/writerEpoch', message: 'name the current writer epoch' },
        ]);
      const reason = readString(request.body, 'reason');
      unwrapDomain(
        await releaseOperatorHostedPlanWriter(store, writerEpoch, reason),
      );
      return noContent(204);
    },

    setOperatorHostedPlan: async (request): Promise<HandlerResult> => {
      const sourceRevision = readProperty(request.body, 'sourceRevision');
      const writerEpoch = readProperty(request.body, 'writerEpoch');
      const controls = readProperty(request.body, 'controls');
      if (
        typeof sourceRevision !== 'number' ||
        controls === null ||
        typeof controls !== 'object'
      )
        throw new RequestContractError('body', [
          { path: '/', message: 'name the source and controls revisions' },
        ]);
      const accountId = readParameter(request, 'accountId');
      return accountAnswer(
        unwrapDomain(
          await setOperatorHostedPlan(
            store,
            accountId,
            controlsChangeOf(controls),
            {
              sourceRevision,
              plan: readProperty(request.body, 'plan'),
              ...(typeof writerEpoch === 'number' ? { writerEpoch } : {}),
            },
            Object.keys(controls).length > 1,
            clock(),
            (converted) => {
              recordTrialEnded(
                dependencies.analytics,
                accountId,
                'billing',
                converted,
              );
            },
          ),
        ),
      );
    },

    removeOperatorAccount: async (request): Promise<HandlerResult> => {
      unwrapDomain(
        await removeOperatorAccount(store, readParameter(request, 'accountId')),
      );
      return { status: 200, mediaType: jsonMediaType, body: { removed: true } };
    },

    readOperatorTotals: async (request): Promise<HandlerResult> => {
      const month = queryValue(request, 'month');
      const totals = unwrapDomain(
        await readOperatorTotals(
          store,
          typeof month === 'string' ? month : null,
          clock(),
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          month: totals.month,
          publishedTransferBytes: Number(totals.publishedTransferBytes),
          downloadBytes: Number(totals.downloadBytes),
          objectWrites: Number(totals.objectWrites),
          objectReads: Number(totals.objectReads),
        },
      };
    },

    listOperatorAccountEvents: async (request): Promise<HandlerResult> => {
      const after = queryValue(request, 'after');
      const limit = queryValue(request, 'limit');
      const page = unwrapDomain(
        await listAccountEvents(
          store,
          typeof after === 'number' ? after : 0,
          typeof limit === 'number' ? limit : null,
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          events: page.events,
          cursor: page.cursor,
        },
      };
    },

    recordOperatorAnalyticsEvent: (request): Promise<HandlerResult> => {
      const name = readString(request.body, 'name');
      const key = readString(request.body, 'key');
      const at = new Date(readString(request.body, 'at'));
      if (Number.isNaN(at.getTime()))
        throw new RequestContractError('body', [
          { path: '/at', message: 'name the time of the billing fact' },
        ]);
      // The answer is the same when the recorder drops the event, so the
      // billing service cannot learn the analytics choice of an account.
      dependencies.analytics.recordBilling(
        readParameter(request, 'accountId'),
        name,
        readProperty(request.body, 'properties'),
        key,
        at,
      );
      return Promise.resolve(noContent(204));
    },

    redeemAccountHandoff: async (request): Promise<HandlerResult> => {
      const token = readString(request.body, 'token');
      const account = unwrapDomain(
        await redeemHandoff(store, secretDigest.digest(token)),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: { accountId: account.accountId, email: account.email },
      };
    },
  };
}
