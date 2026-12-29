/**
 * The Cloudflare Turnstile widget of the sign-up form.
 *
 * The page loads the script of Cloudflare only when the setup state names a
 * site key, so an installation with the check off loads nothing from
 * Cloudflare. The widget gives one token, which works once, so the form asks
 * for a new one after each sign-up that it sends.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { botCheckSpaceClassName, Notice } from '@tidynotebook/ui';
import { useTheme } from '../../app/theme.ts';

const scriptAddress =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** The action name that the server expects. */
const action = 'signup';

type RenderOptions = {
  readonly sitekey: string;
  readonly action: string;
  readonly theme: 'light' | 'dark';
  readonly size: 'flexible';
  readonly callback: (token: string) => void;
  readonly 'expired-callback': () => void;
  readonly 'error-callback': () => void;
};

/** The part of the script API that the form uses. */
type TurnstileApi = {
  render(container: HTMLElement, options: RenderOptions): string | undefined;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
};

function isTurnstileApi(value: unknown): value is TurnstileApi {
  if (value === null || typeof value !== 'object') return false;
  const members = Object.fromEntries(Object.entries(value));
  return (
    typeof members.render === 'function' &&
    typeof members.reset === 'function' &&
    typeof members.remove === 'function'
  );
}

function loadedApi(): TurnstileApi | null {
  const value: unknown = Reflect.get(window, 'turnstile');
  return isTurnstileApi(value) ? value : null;
}

let loading: Promise<TurnstileApi> | null = null;

/** Loads the script once for the page. A failed load can try again. */
function loadTurnstile(): Promise<TurnstileApi> {
  const ready = loadedApi();
  if (ready !== null) return Promise.resolve(ready);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptAddress;
    script.async = true;
    script.addEventListener('load', () => {
      const api = loadedApi();
      if (api === null) reject(new Error('Turnstile did not start.'));
      else resolve(api);
    });
    script.addEventListener('error', () => {
      script.remove();
      reject(new Error('Turnstile did not load.'));
    });
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/**
 * Shows the widget and reports its token, or `null` while it has none.
 * A change of `round` asks the widget for a new token.
 */
export function TurnstileWidget({
  siteKey,
  round,
  onToken,
}: {
  readonly siteKey: string;
  readonly round: number;
  readonly onToken: (token: string | null) => void;
}): ReactNode {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const report = useRef(onToken);
  report.current = onToken;
  const { resolved } = useTheme();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    void loadTurnstile().then(
      (api) => {
        const element = container.current;
        if (cancelled || element === null) return;
        const id = api.render(element, {
          sitekey: siteKey,
          action,
          theme: resolved,
          size: 'flexible',
          callback: (token) => {
            report.current(token);
          },
          'expired-callback': () => {
            report.current(null);
          },
          'error-callback': () => {
            report.current(null);
          },
        });
        if (id !== undefined) widget.current = { api, id };
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      const shown = widget.current;
      widget.current = null;
      if (shown !== null) shown.api.remove(shown.id);
      report.current(null);
    };
  }, [siteKey, resolved]);

  useEffect(() => {
    if (round === 0) return;
    const shown = widget.current;
    report.current(null);
    if (shown !== null) shown.api.reset(shown.id);
  }, [round]);

  return (
    <div className="grid w-full items-center *:col-start-1 *:row-start-1">
      <div
        ref={container}
        className={`${botCheckSpaceClassName} ${failed ? 'invisible' : ''}`}
      />
      {failed ? (
        <Notice
          compact
          tone="problem"
          message="The security check did not load. Allow challenges.cloudflare.com, then reload."
        />
      ) : null}
    </div>
  );
}
