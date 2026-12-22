import { getSyncProtocol, syncNoticesProtocol } from '@tidynotebook/api-client';

export { loadSyncNoticesTransport } from '@tidynotebook/api-client';

/**
 * Whether the server offers the notice stream now. It throws when no server
 * answers, and a proxy that answers for a stopped server counts as none.
 */
export async function noticesOffered(): Promise<boolean> {
  const answer = await getSyncProtocol();
  if (answer.response === undefined || answer.response.status >= 500)
    throw new Error('No server answered.');
  return answer.data?.liveNotificationProtocol === syncNoticesProtocol;
}
