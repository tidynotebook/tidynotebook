import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { configureClient } from '@tidynotebook/api-client';
import { syncPushChannel } from './push.ts';

const page = new Window({ url: 'https://notes.example.test/' });
let subscribed = true;
const registration = {
  pushManager: {
    getSubscription: () =>
      Promise.resolve(
        subscribed
          ? {
              unsubscribe: () => {
                subscribed = false;
                return Promise.resolve(true);
              },
            }
          : null,
      ),
  },
};
for (const [name, value] of Object.entries({
  localStorage: page.localStorage,
  navigator: {
    serviceWorker: { getRegistration: () => Promise.resolve(registration) },
  },
  PushManager: class {},
  Notification: { permission: 'granted' },
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const key = 'tidy-notebook.push-channel';

for (const kept of ['a/phone', 'a/phone/remove'])
  await test(`an account sends no request for the channel ${kept} of another account`, async (t) => {
    const fetched = t.mock.method(globalThis, 'fetch', () =>
      Promise.resolve(Response.json({}, { status: 404 })),
    );
    configureClient(page.location.origin, undefined);
    subscribed = true;
    page.localStorage.setItem(key, kept);
    await syncPushChannel('b', false);
    assert.equal(fetched.mock.callCount(), 0);
    assert.equal(subscribed, false);
    assert.equal(page.localStorage.getItem(key), null);
  });
