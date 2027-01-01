import assert from 'node:assert/strict';
import test from 'node:test';
import { environmentBuild, withBuild } from './app-build.ts';

const commit = 'f42ca30f112233445566778899aabbccddeeff00';

await test('the document gets the version and the commit of the build', () => {
  const source = '<html __TIDYNOTEBOOK_VERSION__ "__TIDYNOTEBOOK_COMMIT__">';
  assert.equal(
    withBuild(source, { version: '0.39.0+f42ca30f', commit }),
    `<html 0.39.0+f42ca30f "${commit}">`,
  );
  assert.equal(
    withBuild(source, { version: 'development', commit: null }),
    '<html development "">',
  );
});

await test('a build without a commit is a development build', () => {
  assert.deepEqual(environmentBuild({}), {
    version: 'development',
    commit: null,
  });
});

await test('a version and a commit that differ stop the build', () => {
  for (const version of ['', '0.39.0+aaaaaaaa'])
    assert.throws(
      () =>
        environmentBuild({
          TIDYNOTEBOOK_BUILD_VERSION: version,
          TIDYNOTEBOOK_BUILD_COMMIT: commit,
        }),
      /must name one commit/,
    );
});
