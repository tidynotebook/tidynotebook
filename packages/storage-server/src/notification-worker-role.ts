import { hkdfSync } from 'node:crypto';
import { withCredentials } from './profiles.ts';

export const notificationWorkerRole = 'notesapp_worker';

export function notificationWorkerPassword(runtimePassword: string): string {
  return Buffer.from(
    hkdfSync(
      'sha256',
      runtimePassword,
      'notesapp database worker v1',
      'notesapp notification worker login',
      32,
    ),
  ).toString('base64url');
}

export function notificationWorkerUrl(runtimeUrl: string): string {
  const url = new URL(runtimeUrl);
  const password =
    url.searchParams.get('password') ?? decodeURIComponent(url.password);
  url.searchParams.delete('user');
  url.searchParams.delete('password');
  return withCredentials(
    url.href,
    notificationWorkerRole,
    notificationWorkerPassword(password),
  );
}
