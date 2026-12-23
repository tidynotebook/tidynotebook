import { useState, type ReactNode } from 'react';
import { signInWithProvider } from '@tidynotebook/api-client';
import { Button, Notice, Stack } from '@tidynotebook/ui';
import { problemMessage } from '../../app/problem-message.ts';
import { signInRoute } from '../../lib/sign-in-return.ts';
import { withSignUpRef } from '../../lib/sign-up-ref.ts';
// The mark is a file of the build and not JSX, because its colours belong to
// Google and stay out of the theme registry. The address is of this origin,
// so no request goes to Google before the person selects the button.
import googleMark from './google-mark.svg';

/**
 * **Continue with Google**, on the sign-in and the sign-up pages when the
 * installation names a Google OAuth client.
 *
 * The server answers the address of Google, and the browser leaves the page
 * for it. After Google, the server sends the browser to `callbackURL`, or to
 * the sign-in page with the code of a failure.
 *
 * The button follows the branding guidelines of Google: the standard G at
 * 20 px before the words, and one of the permitted labels. The button around
 * it is a secondary button of the product, so it follows the theme. The G is
 * decoration, and the words are the name of the button.
 */
export function GoogleSignIn({
  callbackURL,
  signUpRef,
}: {
  /** The path of this origin that a successful sign-in opens. */
  readonly callbackURL: string;
  /** The channel tag of the page, or `null` for none. */
  readonly signUpRef: string | null;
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
        errorCallbackURL: withSignUpRef(signInRoute, signUpRef),
        ...(signUpRef === null ? {} : { additionalData: { ref: signUpRef } }),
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
        icon={<img src={googleMark} alt="" width={20} height={20} />}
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
