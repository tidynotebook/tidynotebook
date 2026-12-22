import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assetUrlPrefix,
  sourcemapUploadArguments,
} from './upload-source-maps.mjs';

await test('the stored path of an asset is the path that the browser loads', () => {
  const args = sourcemapUploadArguments('/work/assets', 'core@abc');
  const prefix = args[args.indexOf('--url-prefix') + 1];
  assert.equal(prefix, assetUrlPrefix);
  // The CLI joins the prefix and the file name with no separator.
  assert.equal(`${prefix}clock-B1isdAS1.js`, '~/assets/clock-B1isdAS1.js');
});

await test('the upload names the release, the organization and the project', () => {
  const args = sourcemapUploadArguments('/work/assets', 'core@abc');
  assert.equal(args[args.indexOf('--release') + 1], 'core@abc');
  assert.equal(
    args[args.indexOf('--org') + 1],
    process.env.SENTRY_ORG ?? 'tidynotebook',
  );
  assert.equal(
    args[args.indexOf('--project') + 1],
    process.env.SENTRY_PROJECT ?? 'core-web',
  );
});

await test('the upload sends the files as the image serves them', () => {
  const args = sourcemapUploadArguments('/work/assets', 'core@abc');
  assert.deepEqual(args.slice(0, 3), ['sourcemap', 'upload', '/work/assets']);
  assert.ok(args.includes('--no-rewrite'));
});
