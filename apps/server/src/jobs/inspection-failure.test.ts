import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectionErrors, inspectionFailure } from './inspection-failure.ts';

await test('each image failure has one fixed cause and action', () => {
  const expected = [
    'The image is too large. Use a smaller image.',
    'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
    'The image does not match its file type. Export it as PNG, JPEG, GIF or WebP, then try again.',
    'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
  ];
  for (const [index, error] of inspectionErrors.entries()) {
    assert.deepEqual(inspectionFailure(error), {
      ok: false,
      error,
      reason: expected[index],
    });
  }
});

await test('a check that takes too long says nothing about the image', () => {
  assert.deepEqual(inspectionFailure('timeout'), {
    ok: false,
    error: 'timeout',
    reason: 'The server is busy. Try again.',
  });
});
