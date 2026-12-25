import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import { findImages, imageTypeOf, type ImageSource } from './lost-images.ts';

const source = (change: Partial<ImageSource> = {}): ImageSource => ({
  known: () => null,
  size: () => Promise.resolve(10),
  read: (digest) => Promise.resolve(`object-${digest}`),
  ...change,
});

const states = async (
  digests: string,
  from: ImageSource,
  limits?: Parameters<typeof findImages>[2],
  now?: () => number,
) =>
  (await findImages(digests.split(''), from, limits, now)).map(
    ({ state }) => state,
  );

await test('an image is found from its bytes, and a known one is not read again', async () => {
  const read: string[] = [];
  const images = await findImages(
    ['a', 'b', 'c', 'd'],
    source({
      known: (digest) =>
        digest === 'b' ? { objectId: 'old' } : digest === 'c' ? 'gone' : null,
      size: (digest) => Promise.resolve(digest === 'd' ? null : 10),
      read: (digest) => {
        read.push(digest);
        return Promise.resolve('new');
      },
    }),
  );
  assert.deepEqual(images, [
    { digest: 'a', state: 'found', objectId: 'new' },
    { digest: 'b', state: 'found', objectId: 'old' },
    { digest: 'c', state: 'missing' },
    { digest: 'd', state: 'missing' },
  ]);
  assert.deepEqual(read, ['a']);
});

await test('bytes that are no image, and a known image with no bytes, are missing', async () => {
  assert.deepEqual(
    await states('a', source({ read: () => Promise.resolve(null) })),
    ['missing'],
  );
  assert.deepEqual(
    await states(
      'a',
      source({
        known: () => ({ objectId: 'old' }),
        size: () => Promise.resolve(null),
      }),
    ),
    ['missing'],
  );
});

await test('one request stops at its limits and always reads one image', async () => {
  const limits = { bytes: 25, ms: 100 };
  assert.deepEqual(await states('abcd', source(), limits), [
    'found',
    'found',
    'later',
    'later',
  ]);
  const large = source({ size: () => Promise.resolve(30) });
  assert.deepEqual(await states('ab', large, limits), ['found', 'later']);
  let time = 0;
  const clock = () => (time += 60);
  assert.deepEqual(await states('abc', source(), limits, clock), [
    'found',
    'found',
    'later',
  ]);
});

await test('a busy server lets the rest wait, and refuses a request with no progress', async () => {
  const busy = (after: number) => {
    let reads = 0;
    return source({
      read: () =>
        reads++ < after
          ? Promise.resolve('object')
          : Promise.reject(new OperationalError('capacity', 'busy')),
    });
  };
  assert.deepEqual(await states('abc', busy(1)), ['found', 'later', 'later']);
  await assert.rejects(states('abc', busy(0)), /busy/);
});

await test('the first bytes state the type of an image', () => {
  const type = (text: string) => imageTypeOf(Buffer.from(text, 'latin1'));
  assert.equal(type('\x89PNG\r\n\x1a\n1234'), 'image/png');
  assert.equal(type('\xff\xd8\xff\xe0'), 'image/jpeg');
  assert.equal(type('GIF89a123456'), 'image/gif');
  assert.equal(type('RIFF\n\n\n\nWEBP'), 'image/webp');
  for (const text of ['', 'RIFF', '<svg xmlns=', '%PDF-1.7'])
    assert.equal(type(text), null, text);
});
