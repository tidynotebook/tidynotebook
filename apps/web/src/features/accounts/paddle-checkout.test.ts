import assert from 'node:assert/strict';
import test from 'node:test';
import { openPaddleCheckout } from './paddle-checkout.ts';

const checkout = {
  kind: 'ready',
  transactionId: 'txn_00000000000000000000000001',
  environment: 'sandbox',
  clientToken: 'test_example',
} as const;

function withCheckoutBrowser(
  t: { after(cleanup: () => void): void },
  search: string,
) {
  let callback: ((event: unknown) => void) | undefined;
  const calls: unknown[] = [];
  const paddle: NonNullable<Window['Paddle']> = {
    Initialized: false,
    Environment: {
      set: (name) => {
        calls.push(name);
      },
    },
    Initialize: (input) => {
      callback = input.eventCallback;
    },
    Update: () => assert.fail('The fake needs initialization.'),
    Checkout: {
      open: (input) => {
        calls.push(input);
      },
      close: () => {
        calls.push('close');
      },
    },
  };
  for (const [name, value] of Object.entries({
    document: { documentElement: { classList: { contains: () => false } } },
    location: { search },
    window: {
      Paddle: paddle,
      matchMedia: () => ({ matches: false }),
      setTimeout,
      clearTimeout,
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (previous === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, previous);
    });
  }
  return { calls, event: (data: unknown) => callback?.(data) };
}

await test('checkout will not open while an unchecked payment query remains', async (t) => {
  const browser = withCheckoutBrowser(t, '?_ptxn=unverified');
  assert.equal(
    await openPaddleCheckout(checkout, new AbortController().signal),
    'unavailable',
  );
  assert.deepEqual(browser.calls, []);
});

await test('checkout opens only its verified transaction and ignores completion for another transaction', async (t) => {
  const browser = withCheckoutBrowser(t, '');
  const result = openPaddleCheckout(checkout, new AbortController().signal);
  await Promise.resolve();
  assert.deepEqual(browser.calls, [
    'sandbox',
    {
      transactionId: checkout.transactionId,
      settings: {
        displayMode: 'overlay',
        allowLogout: false,
        showAddDiscounts: false,
        theme: 'light',
      },
    },
  ]);
  browser.event({
    name: 'checkout.completed',
    data: { transaction_id: 'foreign' },
  });
  assert.equal(browser.calls.length, 2);
  browser.event({
    name: 'checkout.completed',
    data: { transaction_id: checkout.transactionId },
  });
  assert.equal(await result, 'paid');
  assert.equal(browser.calls.at(-1), 'close');
});
