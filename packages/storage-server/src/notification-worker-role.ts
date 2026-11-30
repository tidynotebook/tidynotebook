import { hkdfSync } from 'node:crypto';
import { withCredentials } from './profiles.ts';

export const notificationWorkerRole = 'notesapp_worker';

/** Neither application role alone has the credential of the worker. */
export function notificationWorkerPassword(
  runtime: string,
  identity: string,
): string {
  return Buffer.from(
    hkdfSync('sha256', runtime, identity, 'notesapp notification worker', 32),
  ).toString('base64url');
}

export function notificationWorkerUrl(
  runtimeUrl: string,
  identityUrl: string,
): string {
  const password = notificationWorkerPassword(
    decodeURIComponent(new URL(runtimeUrl).password),
    decodeURIComponent(new URL(identityUrl).password),
  );
  return withCredentials(runtimeUrl, notificationWorkerRole, password);
}
