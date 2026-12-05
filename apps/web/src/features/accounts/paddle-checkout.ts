import type { OpenHostedCheckoutResponse } from '@notesapp/api-client';
import { queryValues } from '../../lib/address-query.ts';

type ReadyCheckout = Extract<OpenHostedCheckoutResponse, { kind: 'ready' }>;
type CheckoutOutcome = 'paid' | 'closed' | 'unavailable';
type EventCallback = (event: unknown) => void;

type Paddle = {
  readonly Initialized: boolean;
  readonly Environment: { set(environment: 'sandbox'): void };
  Initialize(input: { token: string; eventCallback: EventCallback }): void;
  Update(input: { eventCallback: EventCallback }): void;
  readonly Checkout: {
    open(input: {
      transactionId: string;
      settings: {
        displayMode: 'overlay';
        allowLogout: false;
        showAddDiscounts: false;
        theme: 'light' | 'dark';
      };
    }): void;
    close(): void;
  };
};

declare global {
  interface Window {
    Paddle?: Paddle;
  }
}

let loading: Promise<Paddle> | undefined;

function loadPaddle(): Promise<Paddle> {
  if (window.Paddle !== undefined) return Promise.resolve(window.Paddle);
  loading ??= new Promise<Paddle>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = (): void => {
      loading = undefined;
      script.remove();
      reject(new Error('Paddle could not load.'));
    };
    script.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    const timeout = window.setTimeout(fail, 15_000);
    script.addEventListener(
      'load',
      () => {
        window.clearTimeout(timeout);
        if (window.Paddle === undefined) fail();
        else resolve(window.Paddle);
      },
      { once: true },
    );
    script.addEventListener(
      'error',
      () => {
        window.clearTimeout(timeout);
        fail();
      },
      { once: true },
    );
    document.head.append(script);
  });
  return loading;
}

export async function openPaddleCheckout(
  input: ReadyCheckout,
  signal: AbortSignal,
): Promise<CheckoutOutcome> {
  if (
    signal.aborted ||
    queryValues(location.search, '_ptxn')?.length !== 0 ||
    !input.clientToken.startsWith(
      input.environment === 'sandbox' ? 'test_' : 'live_',
    )
  )
    return 'unavailable';
  try {
    const paddle = await loadPaddle();
    if (signal.aborted || queryValues(location.search, '_ptxn')?.length !== 0)
      return 'unavailable';
    return await new Promise<CheckoutOutcome>((resolve) => {
      let finished = false;
      const finish = (outcome: CheckoutOutcome): void => {
        if (finished) return;
        finished = true;
        signal.removeEventListener('abort', abort);
        window.clearTimeout(loadTimeout);
        resolve(outcome);
      };
      const abort = (): void => {
        finish('closed');
        paddle.Checkout.close();
      };
      const loadTimeout = window.setTimeout(() => {
        finish('unavailable');
        paddle.Checkout.close();
      }, 20_000);
      const eventCallback: EventCallback = (event) => {
        if (
          finished ||
          typeof event !== 'object' ||
          event === null ||
          !('name' in event)
        )
          return;
        if (event.name === 'checkout.error') {
          finish('unavailable');
          return;
        }
        const data = 'data' in event ? event.data : undefined;
        if (
          typeof data !== 'object' ||
          data === null ||
          !('transaction_id' in data) ||
          data.transaction_id !== input.transactionId
        )
          return;
        if (event.name === 'checkout.loaded') window.clearTimeout(loadTimeout);
        if (event.name === 'checkout.closed') finish('closed');
        if (event.name === 'checkout.completed') {
          finish('paid');
          paddle.Checkout.close();
        }
      };
      signal.addEventListener('abort', abort, { once: true });
      try {
        if (paddle.Initialized) {
          paddle.Update({ eventCallback });
        } else {
          if (input.environment === 'sandbox')
            paddle.Environment.set('sandbox');
          paddle.Initialize({ token: input.clientToken, eventCallback });
        }
        paddle.Checkout.open({
          transactionId: input.transactionId,
          settings: {
            displayMode: 'overlay',
            allowLogout: false,
            showAddDiscounts: false,
            theme:
              document.documentElement.classList.contains('theme-dark') ||
              (!document.documentElement.classList.contains('theme-light') &&
                window.matchMedia('(prefers-color-scheme: dark)').matches)
                ? 'dark'
                : 'light',
          },
        });
      } catch {
        finish('unavailable');
      }
    });
  } catch {
    return 'unavailable';
  }
}
