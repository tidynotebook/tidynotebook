/**
 * Turns successful contract operations into analytics events. It runs after
 * the handler of each operation and never changes or delays the answer.
 */
import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyRequest } from 'fastify';
import type { OperationId } from '@tidynotebook/api-contract';
import {
  analyticsToolNames,
  noSignUpRef,
  type AnalyticsProperties,
  type AssistantProvider,
  type NewAccountSettings,
} from '@tidynotebook/core';
import { requestActor, type ResolvedActor } from '../auth/actor.ts';
import type { HandlerResult, OperationObserver } from '../plugins/register.ts';
import type { ToolCallListener } from '../mcp/protocol.ts';
import { editedNotes, mutationKey, operationEvents } from './operations.ts';
import { asksNotToTrack } from './privacy.ts';
import { readProperty } from '../values.ts';
import type { ActiveClient, Analytics } from './recorder.ts';

/** A connected assistant acts through a grant, a script through a key. */
export function clientOf(resolved: ResolvedActor): ActiveClient {
  if (resolved.delegatedGrantId !== undefined) return 'mcp';
  return resolved.sessionId === null ? 'api' : 'web';
}

/** The operations that say nothing about the use of the product. */
const passive: ReadonlySet<OperationId> = new Set(['ingestClientBatch']);

/** The parts of a request that the observer reads. */
export type ObservedRequest = Pick<
  FastifyRequest,
  'headers' | 'body' | 'params'
>;

export type ObserverOptions<R extends ObservedRequest> = {
  /** The verified actor of a request. */
  readonly actorOf: (request: R) => ResolvedActor | undefined;
  readonly now?: () => number;
};

/** The observer of the contract operations of a running server. */
export function analyticsOperationObserver(
  analytics: Analytics,
): OperationObserver {
  return analyticsObserver(analytics, { actorOf: requestActor });
}

export function analyticsObserver<R extends ObservedRequest>(
  analytics: Analytics,
  options: ObserverOptions<R>,
): (id: OperationId, request: R, result: HandlerResult) => void {
  const now = options.now ?? Date.now;
  const { actorOf } = options;
  // One `note.edited` per note each hour is enough to see the use of the
  // editor, and it keeps a typing session from sending an event per save.
  const edits = new Map<string, number>();
  // A retried mutation answers its stored outcome again, which the handler
  // marks as `replayed` on any replica, so only a new commit makes events.
  // The receipt identity of the commit (workspace, account, mutation id)
  // gives each event its stable id, and is kept for a while, so two answers
  // of one commit in this process record once.
  const mutations = new Set<string>();
  return (id, request, result) => {
    if (analytics.policy === null || result.status >= 300) return;
    const resolved = actorOf(request);
    if (resolved === undefined) return;
    // A refused request leaves no trace, so it cannot use up the daily
    // activity or the hourly edit of a request that is tracked.
    if (asksNotToTrack(request.headers)) return;
    // A repeated answer is not a new use of the product, so it does not
    // mark the account active on a new day either.
    if (result.replayed === true) return;
    const client = clientOf(resolved);
    const context = { accountId: resolved.actor.accountId };
    if (!passive.has(id)) analytics.markActive(context, client);
    const mutation = mutationKey(request.body);
    const workspaceId = readProperty(request.params, 'workspaceId');
    const key =
      mutation === null
        ? null
        : `${typeof workspaceId === 'string' ? workspaceId : ''}:${mutation}`;
    if (key !== null) {
      const seen = `${context.accountId}:${key}`;
      if (mutations.has(seen)) return;
      if (mutations.size > 50_000) mutations.clear();
      mutations.add(seen);
    }
    const facts = {
      client,
      body: request.body,
      params: request.params,
      answer: result.body,
    };
    operationEvents(id, facts).forEach((event, index) => {
      analytics.record(
        context,
        event,
        key === null ? undefined : `${id}:${key}:${String(index)}`,
      );
    });
    const nowMs = now();
    const hour = Math.floor(nowMs / 3_600_000);
    if (edits.size > 50_000) edits.clear();
    const workspace = typeof workspaceId === 'string' ? workspaceId : '';
    for (const fileId of editedNotes(id, facts)) {
      const editKey = `${context.accountId}:${workspace}:${fileId}`;
      if (edits.get(editKey) === hour) continue;
      edits.set(editKey, hour);
      // The id comes from the note and the UTC hour, so a second replica
      // that sees an edit of the same note in the same hour sends the same
      // event, and the service keeps one.
      analytics.record(
        context,
        { name: 'note.edited', properties: { client } },
        `edit:${workspace}:${fileId}:${String(hour)}`,
        new Date(nowMs),
      );
    }
  };
}

/** Reports each MCP tool call as `assistant.tool_called`. */
export function toolCallListener(analytics: Analytics): ToolCallListener {
  return (accountId, tool, outcome, doNotTrack) => {
    if (doNotTrack) return;
    const name = analyticsToolNames.find((entry) => entry === tool) ?? 'other';
    analytics.capture({ accountId }, 'assistant.tool_called', {
      tool: name,
      outcome,
    });
  };
}

/**
 * Reports `account.signed_in` for a session that a person started. The
 * identity user is turned into its account first; a user with no account
 * reports nothing.
 */
export function signInReporter(
  analytics: Analytics,
  identity: { sessionAccount(authUserId: string): Promise<string | null> },
): (authUserId: string, headers: Headers) => void {
  return (authUserId, headers) => {
    if (analytics.policy === null) return;
    const doNotTrack = asksNotToTrack(headers);
    if (doNotTrack) return;
    identity.sessionAccount(authUserId).then(
      (accountId) => {
        if (accountId !== null)
          analytics.capture({ accountId }, 'account.signed_in', {});
      },
      () => undefined,
    );
  };
}

/** How a new account came in, and the request that made it. */
export type AccountMade = {
  readonly method: AnalyticsProperties<'account.signed_up'>['method'];
  /** The channel tag of the sign-up, or `null` for none. */
  readonly ref: string | null;
  /** The headers of the request, when the caller has them. */
  readonly headers: IncomingHttpHeaders | Headers | undefined;
};

/** Reports a new account, and its trial when new accounts get one. */
export function accountMadeReporter(
  analytics: Analytics,
  newAccount: Pick<NewAccountSettings, 'trialSeconds'>,
): (accountId: string, made: AccountMade) => void {
  const trial = (newAccount.trialSeconds ?? 0) > 0;
  return (accountId, { method, ref, headers }) => {
    const context = {
      accountId,
      doNotTrack: headers !== undefined && asksNotToTrack(headers),
    };
    analytics.capture(context, 'account.signed_up', {
      method,
      ref: ref ?? noSignUpRef,
    });
    if (trial) analytics.capture(context, 'trial.started', {});
  };
}

/** Reports `assistant.connected` for a new approval of an assistant app. */
export function assistantConnectedReporter(
  analytics: Analytics,
  identity: { sessionAccount(authUserId: string): Promise<string | null> },
): (authUserId: string, provider: AssistantProvider, headers: Headers) => void {
  return (authUserId, provider, headers) => {
    if (analytics.policy === null || asksNotToTrack(headers)) return;
    identity.sessionAccount(authUserId).then(
      (accountId) => {
        if (accountId !== null)
          analytics.capture({ accountId }, 'assistant.connected', {
            provider,
          });
      },
      () => undefined,
    );
  };
}
