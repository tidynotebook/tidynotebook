/** The live rooms and the notice stream of this process (record 0129). */
import { openSyncListener } from '@tidynotebook/storage-server';
import {
  accountNeedsConsent,
  consentAwareNoticeAccess,
} from '../auth/actor.ts';
import { createLiveRelaySeal } from '../auth/seal.ts';
import { defaultNoticeBounds } from '../notices/bounds.ts';
import { createNoticeGateway } from '../notices/gateway.ts';
import { liveBounds } from '../notices/live-bounds.ts';
import { createLiveCluster } from '../notices/live-cluster.ts';
import type { Authentication } from './authentication.ts';
import type { CompositionContext } from './context.ts';
import type { Stores } from './stores.ts';

export type Realtime = ReturnType<typeof openRealtime>;

export function openRealtime(
  { config, options, opened, log }: CompositionContext,
  { identity, coordination }: Stores,
  { consent, consentWatch }: Authentication,
) {
  const liveCluster = createLiveCluster({
    store: identity,
    consentKey: consentWatch.key,
    noticeAccess: consentAwareNoticeAccess(
      (sessionId, accountId) => identity.noticeAccess(sessionId, accountId),
      (accountId) => accountNeedsConsent(consent, accountId),
    ),
    databaseUrl: config.databaseUrl,
    seal: createLiveRelaySeal(config.authSecret),
  });
  opened.push(() => liveCluster.close());
  const gateway = createNoticeGateway({
    live: liveCluster,
    stores: {
      noticeAccess: (sessionId, accountId) =>
        identity.noticeAccess(sessionId, accountId),
      reserveStream: (id, accountId, tabId, ttlMs, limit) =>
        coordination.reserveStream(id, accountId, tabId, ttlMs, limit),
      renewStream: (id, ttlMs) => coordination.renewStream(id, ttlMs),
      releaseStream: (id) => coordination.releaseStream(id),
    },
    listener: (events) =>
      openSyncListener(
        config.databaseUrl,
        events,
        options.listenerSchedule === undefined
          ? {}
          : { schedule: options.listenerSchedule },
      ),
    bounds: {
      ...defaultNoticeBounds,
      maxFrameBytes: liveBounds.frameBytes,
      ...options.noticeBounds,
    },
    log: {
      opened: () => log.emit('notices.opened', {}),
      closed: (reason) => log.emit('notices.closed', { reason }),
      refused: (reason) => log.emit('notices.refused', { reason }),
      listenerLost: () => log.emit('notices.listener_lost', {}),
      listenerRestored: () => log.emit('notices.listener_restored', {}),
    },
  });
  opened.push(() => gateway.close());
  consentWatch.onChange(gateway.recheckAll);
  return {
    gateway,
    /**
     * Starts the listener once the instance exists. A stream opens only after
     * it listens, so no stream can miss a commit that follows its admission.
     */
    start: (): void => {
      liveCluster.start();
      gateway.start();
    },
    close: async (): Promise<void> => {
      await gateway.close();
      await liveCluster.close();
    },
  };
}
