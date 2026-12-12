import { getSyncProtocol, syncNoticesProtocol } from '@tidynotebook/api-client';

export { loadSyncNoticesTransport } from '@tidynotebook/api-client';

export async function noticesOffered(): Promise<boolean> {
  const answer = await getSyncProtocol();
  return answer.data?.liveNotificationProtocol === syncNoticesProtocol;
}
