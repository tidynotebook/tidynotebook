/** Optional browser continuation must not undo a completed account operation. */
import { readProperty } from '../values.ts';
import { authStorageFailure } from './better-auth.ts';

/** Publish cookies only after a successful, readable continuation response. */
export async function tryRegistrationContinuation(
  run: () => Promise<Response>,
  failed: () => void,
  storagePolicy: 'required' | 'optional' = 'optional',
): Promise<{
  readonly cookies: readonly string[];
  readonly signedIn: boolean;
} | null> {
  try {
    const response = await run();
    if (storagePolicy === 'required') {
      const storage = authStorageFailure(response);
      if (storage !== undefined) throw storage;
    }
    if (!response.ok) {
      failed();
      return null;
    }
    const answer: unknown = await response.json();
    return {
      cookies: response.headers.getSetCookie(),
      signedIn: readProperty(answer, 'signedIn') === true,
    };
  } catch (error) {
    if (storagePolicy === 'required') {
      const storage = authStorageFailure(error);
      if (storage !== undefined) throw storage;
    }
    // Do not pass error objects, proof values or response bodies to the logger.
    failed();
    return null;
  }
}
