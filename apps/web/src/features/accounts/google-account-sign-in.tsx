import { useEffect, useRef, useState, type ReactNode } from 'react';
import { signInWithProvider } from '@tidynotebook/api-client';
import { Notice, Stack } from '@tidynotebook/ui';
import { useSession, useTheme } from '../../app.tsx';
import {
  buttonOptions,
  hasFedCm,
  loadGoogleIdentity,
  newNonce,
  type CredentialResponse,
} from '../../lib/google-identity.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { accountButtonFailureOf } from '../../lib/provider-sign-in.ts';
import { signInRoute } from '../../lib/sign-in-return.ts';
import { GoogleSignIn } from './google-sign-in.tsx';

/**
 * The sign-in with Google of the sign-in and the sign-up pages.
 *
 * With a client ID for the account button, a signed-out page in a browser
 * with FedCM loads the script of Google and shows its button, which names
 * the Google account of the browser when that account used this
 * installation before. Until the button is drawn, and when the script does
 * not load, the page shows **Continue with Google**, the redirect flow.
 */
export function GoogleAccountSignIn({
  clientId,
  callbackURL,
}: {
  /** The client ID of the account button, or `null` for none. */
  readonly clientId: string | null;
  /** The path of this origin that a successful sign-in opens. */
  readonly callbackURL: string;
}): ReactNode {
  const session = useSession();
  const { resolved } = useTheme();
  const frame = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const destination = useRef(callbackURL);
  destination.current = callbackURL;
  const [drawn, setDrawn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const usable =
    clientId !== null && session.status === 'signed-out' && hasFedCm(window);

  useEffect(() => {
    if (!usable) return;
    let cancelled = false;
    const nonce = newNonce(crypto);
    const finish = async (response: CredentialResponse): Promise<void> => {
      const token = response.credential;
      if (typeof token !== 'string' || token === '') {
        setError(accountButtonFailureOf(null));
        return;
      }
      setBusy(true);
      setError('');
      const result = await signInWithProvider({
        body: {
          provider: 'google',
          callbackURL: destination.current,
          errorCallbackURL: signInRoute,
          idToken: { token, nonce },
        },
      });
      if (result.error !== undefined) {
        setBusy(false);
        setError(accountButtonFailureOf(problemCode(result.error)));
        return;
      }
      // A new document loads, so the script of Google leaves with this page.
      window.location.assign(destination.current);
    };
    void loadGoogleIdentity().then(
      (api) => {
        const element = container.current;
        if (cancelled || element === null) return;
        api.initialize({
          client_id: clientId,
          nonce,
          auto_select: false,
          use_fedcm_for_button: true,
          ux_mode: 'popup',
          callback: (response) => {
            void finish(response);
          },
        });
        element.replaceChildren();
        api.renderButton(
          element,
          buttonOptions(
            resolved,
            frame.current?.clientWidth ?? 0,
            document.documentElement.lang || 'en',
          ),
        );
        setDrawn(element.childElementCount > 0);
      },
      () => {
        if (!cancelled) setDrawn(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [usable, clientId, resolved]);

  return (
    <Stack gap={3}>
      <div ref={frame} className="w-full">
        {usable ? (
          <div
            ref={container}
            aria-busy={busy}
            className={drawn ? 'flex w-full justify-center' : 'hidden'}
          />
        ) : null}
        {drawn ? null : <GoogleSignIn callbackURL={callbackURL} />}
      </div>
      {busy ? <Notice tone="info" message="Signing in with Google" /> : null}
      {error === '' ? null : <Notice tone="problem" message={error} />}
    </Stack>
  );
}
