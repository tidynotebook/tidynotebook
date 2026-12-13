/**
 * Google Identity Services, for the Google account button of the sign-in and
 * the sign-up pages.
 *
 * The button of Google names the Google account of the browser when that
 * account signed in to this installation with Google before. It gives an ID
 * token, and the page sends the token to the server, which verifies it.
 *
 * The page loads the script of Google only when the setup state names a
 * client ID, and only in a browser that has FedCM. The button then uses the
 * FedCM flow of Chrome, which needs no change to the opener policy of the
 * page. Another browser keeps the redirect button, because the button of
 * Google can show no account there and its popup needs a weaker opener
 * policy. The page never calls `prompt()`, so Google shows no One Tap window.
 */

/** The one script file of Google Identity Services. */
export const googleIdentityScript = 'https://accounts.google.com/gsi/client';

/** How long the page waits for the script before it keeps the redirect button. */
export const googleIdentityTimeoutMs = 8000;

/** The answer of the button: the ID token in `credential`. */
export type CredentialResponse = { readonly credential?: unknown };

/** The options of `initialize` that the page uses. */
export type IdConfiguration = {
  readonly client_id: string;
  readonly callback: (response: CredentialResponse) => void;
  readonly nonce: string;
  readonly auto_select: false;
  readonly use_fedcm_for_button: true;
  readonly ux_mode: 'popup';
};

/** The options of `renderButton` that the page uses. */
export type ButtonOptions = {
  readonly type: 'standard';
  readonly theme: 'outline' | 'filled_black';
  readonly size: 'large';
  readonly text: 'continue_with';
  readonly shape: 'rectangular';
  readonly logo_alignment: 'left';
  readonly width: number;
  readonly locale: string;
};

/** The part of `google.accounts.id` that the page uses. */
export type GoogleIdentityApi = {
  initialize(configuration: IdConfiguration): void;
  renderButton(parent: HTMLElement, options: ButtonOptions): void;
};

/** Whether a value has the two functions that the page calls. */
export function isGoogleIdentityApi(
  value: unknown,
): value is GoogleIdentityApi {
  if (value === null || typeof value !== 'object') return false;
  return (
    typeof Reflect.get(value, 'initialize') === 'function' &&
    typeof Reflect.get(value, 'renderButton') === 'function'
  );
}

/** `google.accounts.id` of the window, or `null` before the script runs. */
function loadedApi(): GoogleIdentityApi | null {
  const google: unknown = Reflect.get(window, 'google');
  if (google === null || typeof google !== 'object') return null;
  const accounts: unknown = Reflect.get(google, 'accounts');
  if (accounts === null || typeof accounts !== 'object') return null;
  const id: unknown = Reflect.get(accounts, 'id');
  return isGoogleIdentityApi(id) ? id : null;
}

/**
 * Whether this browser has FedCM, which the button of Google uses in place
 * of a popup and of third-party cookies.
 */
export function hasFedCm(scope: object): boolean {
  return 'IdentityCredential' in scope;
}

let loading: Promise<GoogleIdentityApi> | null = null;

/**
 * Loads the script once for the page. A failed or a slow load rejects, so
 * the page keeps the redirect button, and a later page can try again.
 */
export function loadGoogleIdentity(): Promise<GoogleIdentityApi> {
  const ready = loadedApi();
  if (ready !== null) return Promise.resolve(ready);
  loading ??= new Promise<GoogleIdentityApi>((resolve, reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => {
      reject(new Error('Google Identity Services did not load in time.'));
    }, googleIdentityTimeoutMs);
    script.src = googleIdentityScript;
    script.async = true;
    script.addEventListener('load', () => {
      window.clearTimeout(timer);
      const api = loadedApi();
      if (api === null)
        reject(new Error('Google Identity Services did not start.'));
      else resolve(api);
    });
    script.addEventListener('error', () => {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error('Google Identity Services did not load.'));
    });
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** The narrowest and the widest button that Google draws, in pixels. */
const narrowest = 200;
const widest = 400;

/**
 * The options of the button for the theme and the width of the page.
 *
 * Google draws the button, so it follows the branding guidelines of Google.
 * The light theme of the page takes the outlined button, and the dark theme
 * takes the black one. Google shows the account only on a button that is
 * 200 pixels wide or more, so the width stays between the two limits.
 */
export function buttonOptions(
  appearance: 'light' | 'dark',
  width: number,
  locale: string,
): ButtonOptions {
  return {
    type: 'standard',
    theme: appearance === 'dark' ? 'filled_black' : 'outline',
    size: 'large',
    text: 'continue_with',
    shape: 'rectangular',
    logo_alignment: 'left',
    width: Math.min(widest, Math.max(narrowest, Math.floor(width))),
    locale,
  };
}

/** A new random nonce for one page, which Google puts in the ID token. */
export function newNonce(source: Pick<Crypto, 'getRandomValues'>): string {
  const bytes = source.getRandomValues(new Uint8Array(24));
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
