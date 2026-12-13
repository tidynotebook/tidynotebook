import { useState, type ReactNode } from 'react';
import { signInWithProvider } from '@tidynotebook/api-client';
import { Button, Notice, Stack } from '@tidynotebook/ui';
import { problemMessage } from '../../app.tsx';
import { signInRoute } from '../../lib/sign-in-return.ts';

/**
 * **Continue with Google**, on the sign-in and the sign-up pages when the
 * installation names a Google OAuth client.
 *
 * The server answers the address of Google, and the browser leaves the page
 * for it. After Google, the server sends the browser to `callbackURL`, or to
 * the sign-in page with the code of a failure.
 */
export function GoogleSignIn({
  callbackURL,
}: {
  /** The path of this origin that a successful sign-in opens. */
  readonly callbackURL: string;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const start = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await signInWithProvider({
      body: {
        provider: 'google',
        callbackURL,
        errorCallbackURL: signInRoute,
      },
    });
    const address = result.data?.url;
    if (typeof address !== 'string') {
      setBusy(false);
      setError(problemMessage(result.error));
      return;
    }
    // The button stays busy while the browser leaves for Google.
    window.location.assign(address);
  };

  return (
    <Stack gap={3}>
      <Button
        variant="secondary"
        aria-disabled={busy}
        className="w-full"
        onClick={() => {
          void start();
        }}
      >
        {busy ? 'Opening Google' : 'Continue with Google'}
      </Button>
      {error === '' ? null : <Notice tone="problem" message={error} />}
    </Stack>
  );
}
