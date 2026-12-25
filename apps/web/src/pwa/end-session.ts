/**
 * Ends the session of an account that left this device.
 *
 * The session cookie is not readable, so only a request of this browser can end
 * the session. A sign-out without a connection leaves it, and the device keeps
 * that fact until the server ended the session.
 */
import { signOut } from '@tidynotebook/api-client';
import { endsAccount, openAccountKey } from '../app/kept-account.ts';
import { writeStored } from '../app/stored-value.ts';
import { forgetPushChannel } from './push.ts';

/** How long one request can take, so a sign-in page does not wait for ever. */
const requestLimitMs = 8000;

/** Ends the session of the cookie on the server. */
async function revokeSession(): Promise<void> {
  await forgetPushChannel().catch(() => undefined);
  const { response, error } = await signOut({
    body: {},
    signal: AbortSignal.timeout(requestLimitMs),
  });
  if (response?.status !== 401 && (error || !response?.ok))
    throw new Error('The session did not end.');
}

let running: Promise<void> | null = null;

async function end(revoke: () => Promise<void>): Promise<void> {
  const run = async (): Promise<void> => {
    // Another tab can end the session while this one waits for the lock, and
    // the cookie can then belong to the next account.
    if (!endsAccount()) return;
    await revoke();
    writeStored(openAccountKey, 'none');
  };
  await (navigator.locks === undefined
    ? run()
    : navigator.locks.request('notesapp-end-session', run));
}

/**
 * Ends the session that the last sign-out left, if there is one. Without an
 * answer of the server, it runs again when the connection is back, and before
 * each request of the app.
 */
export function endLeftSession(
  revoke: () => Promise<void> = revokeSession,
): Promise<void> {
  running ??= end(revoke)
    .catch((failure: unknown) => {
      window.addEventListener(
        'online',
        () => void endLeftSession(revoke).catch(() => {}),
        { once: true },
      );
      throw failure;
    })
    .finally(() => {
      running = null;
    });
  return running;
}
