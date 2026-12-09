import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalDomains, canonicalEmail } from './canonical-email.ts';

await test('Gmail ignores the dots, the plus tag and the googlemail domain', () => {
  for (const spelling of [
    'john.doe@gmail.com',
    'JohnDoe@Gmail.com',
    ' j.o.h.n.d.o.e+trial@googlemail.com ',
    'johndoe+a+b@gmail.com',
  ])
    assert.equal(canonicalEmail(spelling), 'johndoe@gmail.com', spelling);
});

await test('a provider that ignores the plus tag keeps the dots', () => {
  assert.equal(
    canonicalEmail('Jane.Doe+x@outlook.com'),
    'jane.doe@outlook.com',
  );
  assert.equal(canonicalEmail('jane+x@icloud.com'), 'jane@icloud.com');
  assert.equal(canonicalEmail('jane+x@proton.me'), 'jane@proton.me');
  // Two Microsoft domains are two mailboxes.
  assert.notEqual(
    canonicalEmail('jane@hotmail.com'),
    canonicalEmail('jane@outlook.com'),
  );
});

await test('another domain keeps the stored form', () => {
  assert.equal(
    canonicalEmail('J.Doe+tag@Example.org'),
    'j.doe+tag@example.org',
  );
  assert.equal(canonicalEmail('+tag@gmail.com'), '+tag@gmail.com');
  assert.equal(canonicalEmail('not an address'), null);
});

await test('the lookup reads every domain of one canonical domain', () => {
  assert.deepEqual(canonicalDomains('googlemail.com'), [
    'googlemail.com',
    'gmail.com',
  ]);
  assert.deepEqual(canonicalDomains('outlook.com'), ['outlook.com']);
  assert.deepEqual(canonicalDomains('example.org'), ['example.org']);
});
