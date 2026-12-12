import { encodeSyncNoticesMessage } from '@tidynotebook/api-client';
import {
  createNoticeCoordinator,
  type CoordinatorPorts,
} from '@tidynotebook/sync';
import {
  loadSyncNoticesTransport,
  noticesOffered,
} from '../lib/notice-transport.ts';

export function createTabNoticeStream(
  accountId: string,
  tabId: string,
  listeners: Omit<CoordinatorPorts, 'offered' | 'open' | 'encode'>,
) {
  let transport:
    Awaited<ReturnType<typeof loadSyncNoticesTransport>> | undefined;
  return createNoticeCoordinator(accountId, {
    ...listeners,
    offered: async () => {
      if (!(await noticesOffered())) return false;
      transport ??= await loadSyncNoticesTransport();
      return true;
    },
    open: (handlers) => {
      if (transport === undefined)
        throw new Error('The notice transport did not load.');
      return transport.connectSyncNotices(window.location.origin, handlers, {
        query: { tabId },
      });
    },
    encode: (generation, workspaceIds) =>
      encodeSyncNoticesMessage({
        kind: 'subscribe',
        generation,
        workspaceIds: [...workspaceIds],
      }),
  });
}
