/**
 * The first-party ingest of product analytics events (`POST
 * /api/analytics/events`). The contract bounds the batch and the shape of
 * each value. The recorder checks each event against the catalog and drops
 * what fails, so the answer never says which event passed.
 */
import { requireSessionActor } from '../auth/actor.ts';
import type { Analytics } from '../analytics/recorder.ts';
import { asksNotToTrack } from '../analytics/privacy.ts';
import { noContent, type HandlerMap } from '../plugins/register.ts';
import { NotFoundError } from '../plugins/problem.ts';
import { readProperty } from '../values.ts';

function eventsOf(body: unknown): readonly unknown[] {
  const events = readProperty(body, 'events');
  return Array.isArray(events) ? events : [];
}

export function createAnalyticsHandlers(
  analytics: Analytics,
): Pick<HandlerMap, 'recordAnalyticsEvents'> {
  return {
    recordAnalyticsEvents: async (request) => {
      const resolved = requireSessionActor(request);
      if (analytics.policy === null)
        throw new NotFoundError('Product analytics is off on this server.');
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
