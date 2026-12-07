/**
 * Turns successful contract operations into analytics events. It runs after
 * the handler of each operation and never changes or delays the answer.
 */
import type { FastifyRequest } from 'fastify';
import type { OperationId } from '@notesapp/api-contract';
import { analyticsToolNames } from '@notesapp/core';
import { requestActor, type ResolvedActor } from '../auth/actor.ts';
import type { HandlerResult, OperationObserver } from '../plugins/register.ts';
import type { ToolCallListener } from '../mcp/protocol.ts';
import { editedNotes, operationEvents } from './operations.ts';
import { asksNotToTrack } from './privacy.ts';
import type { ActiveClient, Analytics } from './recorder.ts';

/** A connected assistant acts through a grant, a script through a key. */
export function clientOf(resolved: ResolvedActor): ActiveClient {
  if (resolved.delegatedGrantId !== undefined) return 'mcp';
  return resolved.sessionId === null ? 'api' : 'web';
}

/** The operations that say nothing about the use of the product. */
const passive: ReadonlySet<OperationId> = new Set(['recordAnalyticsEvents']);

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
  return (id, request, result) => {
    if (analytics.policy === null || result.status >= 300) return;
    const resolved = actorOf(request);
    if (resolved === undefined) return;
    const client = clientOf(resolved);
    const context = {
      accountId: resolved.actor.accountId,
      doNotTrack: asksNotToTrack(request.headers),
    };
    if (!passive.has(id)) analytics.markActive(context, client);
    const facts = {
      client,
      body: request.body,
      params: request.params,
      answer: result.body,
    };
    for (const event of operationEvents(id, facts))
      analytics.record(context, event);
    const hour = Math.floor(now() / 3_600_000);
    if (edits.size > 50_000) edits.clear();
    for (const fileId of editedNotes(id, facts)) {
      const key = `${context.accountId}:${fileId}`;
      if (edits.get(key) === hour) continue;
      edits.set(key, hour);
      analytics.capture(context, 'note.edited', { client });
    }
  };
}

/** Reports each MCP tool call as `assistant.tool_called`. */
export function toolCallListener(analytics: Analytics): ToolCallListener {
  return (accountId, tool, outcome) => {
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
