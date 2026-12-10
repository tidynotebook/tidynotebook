/**
 * The first-party ingest of client data (`POST /api/ingest`). The contract
 * bounds the batch and the shape of each value, and the `kind` of a batch
 * picks its checks and its sink. A kind that the operator did not turn on
 * answers 404.
 *
 * Three bounds hold for every kind, before any kind reads an item:
 *
 * - One admission counts the batch against its client address, and an IPv6
 *   address by its /64 prefix, and against its account, in the counter that
 *   every replica shares. A host cannot draw a new address for each batch,
 *   and a signed-in client cannot spread its batches over many addresses.
 *   The admission counts both keys or neither, and a key over its limit is
 *   not written again.
 * - Each item carries a client id. An id that this process saw for the same
 *   kind and account is dropped, and a kind turns the id into its outgoing
 *   id, so a replay to another replica still makes one event downstream.
 *
 * The analytics recorder then checks each event against the catalog and
 * drops what fails, so the answer never says which item passed.
 *
 * Do Not Track and Global Privacy Control stop the analytics kind only. An
 * error report is not tracking: it holds no content and no network address,
 * it goes to a processor of the operator, and it serves the repair of the
 * service (record 0264).
 */
import { requireSessionActor } from '../auth/actor.ts';
import type { Analytics, CaptureContext } from '../analytics/recorder.ts';
import type { BrowserErrorSink } from '../telemetry/browser-errors.ts';
import { asksNotToTrack } from '../analytics/privacy.ts';
import {
  attemptAddress,
  type AttemptCounter,
} from '../plugins/attempt-store.ts';
import { noContent, type HandlerMap } from '../plugins/register.ts';
import { AttemptsExceededError, NotFoundError } from '../plugins/problem.ts';
import { readProperty } from '../values.ts';

/** What a kind may read of the request of a batch. */
export type IngestRequest = {
  readonly userAgent: string | undefined;
};

/** How one kind of batch takes its items. */
export type IngestKind = {
  /** Whether the operator turned this kind on. */
  readonly enabled: () => boolean;
  /** Whether Do Not Track and Global Privacy Control stop the batch. */
  readonly honorsPrivacySignals: boolean;
  /** The items of a valid batch of this kind. */
  readonly items: (body: unknown) => readonly unknown[];
  /** Takes one item that passed the shared bounds. */
  readonly accept: (
    context: CaptureContext,
    item: unknown,
    id: string,
    request: IngestRequest,
  ) => void | Promise<void>;
};

export type IngestDependencies = {
  readonly analytics: Analytics;
  /** The sink of the browser error reports, or `null` when they are off. */
  readonly browserErrors?: BrowserErrorSink | null;
  /** The counter that every replica shares. */
  readonly attempts: AttemptCounter;
  readonly windowMs: number;
  /** The batches that one client address sends in one window. */
  readonly addressMax: number;
  /** The batches that one account sends in one window, over every kind. */
  readonly accountMax: number;
  readonly now?: () => number;
  /** The ids that one process keeps to find a replay. */
  readonly seenLimit?: number;
};

function arrayOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

export function analyticsKind(analytics: Analytics): IngestKind {
  return {
    enabled: () => analytics.policy !== null,
    honorsPrivacySignals: true,
    items: (body) => arrayOf(readProperty(body, 'events')),
    accept: (context, item, id) => {
      const name = readProperty(item, 'name');
      const at = readProperty(item, 'at');
      const consent = readProperty(item, 'consent');
      if (
        typeof name !== 'string' ||
        typeof at !== 'string' ||
        typeof consent !== 'string'
      )
        return;
      analytics.ingest(
        context,
        name,
        readProperty(item, 'properties'),
        id,
        at,
        consent,
      );
    },
  };
}

export function errorsKind(sink: BrowserErrorSink | null): IngestKind {
  return {
    enabled: () => sink !== null,
    honorsPrivacySignals: false,
    items: (body) => arrayOf(readProperty(body, 'events')),
    accept: async (context, item, id, request) => {
      if (sink === null) return;
      await sink.accept({
        accountId: context.accountId,
        id,
        event: readProperty(item, 'event'),
        userAgent: request.userAgent,
      });
    },
  };
}

/** A set of recent keys with a fixed size. The oldest key leaves first. */
function recentKeys(limit: number) {
  const keys = new Set<string>();
  return {
    /** Adds the key, and answers false when it was already there. */
    add(key: string): boolean {
      if (keys.has(key)) return false;
      keys.add(key);
      if (keys.size > limit) {
        const oldest = keys.values().next();
        if (oldest.done !== true) keys.delete(oldest.value);
      }
      return true;
    },
  };
}

export function createIngestHandlers(
  dependencies: IngestDependencies,
): Pick<HandlerMap, 'ingestClientBatch'> {
  const kinds: Readonly<Record<string, IngestKind>> = {
    analytics: analyticsKind(dependencies.analytics),
    errors: errorsKind(dependencies.browserErrors ?? null),
  };
  const now = dependencies.now ?? Date.now;
  const seen = recentKeys(dependencies.seenLimit ?? 100_000);
  return {
    ingestClientBatch: async (request, reply) => {
      const resolved = requireSessionActor(request);
      const kindName = readProperty(request.body, 'kind');
      const kind =
        typeof kindName === 'string' && Object.hasOwn(kinds, kindName)
          ? kinds[kindName]
          : undefined;
      if (kind === undefined || !kind.enabled())
        throw new NotFoundError('This kind of data is off on this server.');
      const { accountId } = resolved.actor;
      const admission = await dependencies.attempts.admit(
        [
          {
            key: `ingest:${attemptAddress(request.ip)}`,
            max: dependencies.addressMax,
          },
          { key: `ingest-account:${accountId}`, max: dependencies.accountMax },
        ],
        dependencies.windowMs,
        now(),
      );
      if (!admission.admitted) {
        reply.header(
          'retry-after',
          String(Math.max(1, Math.ceil(admission.ttl / 1000))),
        );
        throw new AttemptsExceededError();
      }
      const context = {
        accountId,
        doNotTrack: asksNotToTrack(request.headers),
      };
      // A refused batch keeps nothing, not even its ids.
      if (context.doNotTrack && kind.honorsPrivacySignals)
        return noContent(202);
      const userAgent = request.headers['user-agent'];
      for (const item of kind.items(request.body)) {
        const id = readProperty(item, 'id');
        if (typeof id !== 'string') continue;
        if (!seen.add(`${String(kindName)}:${accountId}:${id}`)) continue;
        await kind.accept(context, item, id, { userAgent });
      }
      return noContent(202);
    },
  };
}
