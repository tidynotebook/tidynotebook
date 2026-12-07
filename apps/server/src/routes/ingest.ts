/**
 * The first-party ingest of client data (`POST /api/ingest`). The contract
 * bounds the batch and the shape of each value, and the `kind` of a batch
 * picks its checks and its sink. A kind that the operator did not turn on
 * answers 404. The analytics recorder checks each event against the catalog
 * and drops what fails, so the answer never says which event passed.
 */
import { requireSessionActor } from '../auth/actor.ts';
import type { Analytics } from '../analytics/recorder.ts';
import { asksNotToTrack } from '../analytics/privacy.ts';
import { noContent, type HandlerMap } from '../plugins/register.ts';
import { NotFoundError } from '../plugins/problem.ts';
import { readProperty } from '../values.ts';

/** The receivers of each kind of batch. */
export type IngestDependencies = {
  readonly analytics: Analytics;
};

function eventsOf(body: unknown): readonly unknown[] {
  const events = readProperty(body, 'events');
  return Array.isArray(events) ? events : [];
}

export function createIngestHandlers(
  dependencies: IngestDependencies,
): Pick<HandlerMap, 'ingestClientBatch'> {
  const { analytics } = dependencies;
  return {
    ingestClientBatch: async (request) => {
      const resolved = requireSessionActor(request);
      const kind = readProperty(request.body, 'kind');
      if (kind !== 'analytics' || analytics.policy === null)
        throw new NotFoundError('This kind of data is off on this server.');
      const context = {
        accountId: resolved.actor.accountId,
        doNotTrack: asksNotToTrack(request.headers),
      };
      for (const event of eventsOf(request.body)) {
        const name = readProperty(event, 'name');
        if (typeof name !== 'string') continue;
        analytics.ingest(context, name, readProperty(event, 'properties'));
      }
      return noContent(202);
    },
  };
}
