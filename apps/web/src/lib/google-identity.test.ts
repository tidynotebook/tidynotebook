import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buttonOptions,
  hasFedCm,
  isGoogleIdentityApi,
  newNonce,
} from './google-identity.ts';

await test('the button follows the theme of the page', () => {
  assert.equal(buttonOptions('light', 320, 'en').theme, 'outline');
  assert.equal(buttonOptions('dark', 320, 'en').theme, 'filled_black');
  const options = buttonOptions('light', 320, 'en');
  assert.equal(options.type, 'standard');
  assert.equal(options.size, 'large');
  assert.equal(options.text, 'continue_with');
  assert.equal(options.locale, 'en');
});

await test('the button stays wide enough to show the account, and no wider than Google draws', () => {
  assert.equal(buttonOptions('light', 120, 'en').width, 200);
  assert.equal(buttonOptions('light', 333.7, 'en').width, 333);
  assert.equal(buttonOptions('light', 900, 'en').width, 400);
});

await test('only a browser with FedCM loads the button of Google', () => {
  assert.equal(hasFedCm({ IdentityCredential: class {} }), true);
  assert.equal(hasFedCm({}), false);
});

await test('the page calls only an API that has both functions', () => {
  assert.equal(
    isGoogleIdentityApi({ initialize: () => {}, renderButton: () => {} }),
    true,
  );
  assert.equal(isGoogleIdentityApi({ initialize: () => {} }), false);
  assert.equal(isGoogleIdentityApi(null), false);
  assert.equal(isGoogleIdentityApi('google'), false);
});

await test('each page gets a new nonce of URL-safe characters', () => {
  const first = newNonce(crypto);
  const second = newNonce(crypto);
  assert.match(first, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(first, second);
});
