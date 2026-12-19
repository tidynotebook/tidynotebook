import assert from 'node:assert/strict';
import test from 'node:test';
import {
  diagnosticImage,
  githubRepository,
  publicationImage,
  registryImage,
  releaseImage,
} from './release-registry.mjs';

await test('the repository comes from an HTTPS or an SSH remote', () => {
  for (const url of [
    'https://github.com/tidynotebook/tidynotebook.git',
    'https://github.com/tidynotebook/tidynotebook',
    'git@github.com:tidynotebook/tidynotebook.git',
    'ssh://git@github.com/tidynotebook/tidynotebook.git',
  ])
    assert.equal(githubRepository(url), 'tidynotebook/tidynotebook');
  assert.throws(
    () => githubRepository('https://gitlab.com/a/b.git'),
    /not a GitHub/,
  );
});

await test('future image uses the full repository name', () => {
  assert.equal(
    releaseImage('https://github.com/Example/notebook.git'),
    'ghcr.io/example/notebook',
  );
  assert.equal(
    releaseImage('git@github.com:Example/notebook.git'),
    'ghcr.io/example/notebook',
  );
  assert.throws(() => releaseImage('https://example.com/owner/repository'));
});

await test('registry image accepts fixed package addresses only', () => {
  assert.deepEqual(registryImage('ghcr.io/example/notebook'), {
    reference: 'ghcr.io/example/notebook',
    owner: 'example',
    name: 'notebook',
  });
  for (const reference of [
    undefined,
    {},
    'docker.io/example/core',
    'ghcr.io/example/core:latest',
    'ghcr.io/example/core@sha256:abc',
    'ghcr.io/example/core/child',
  ])
    assert.throws(() => registryImage(reference), /image address is invalid/);
});

await test('publication refuses a legacy draft and keeps a published legacy identity', () => {
  const origin = 'https://github.com/example/notebook';
  assert.equal(
    publicationImage(origin, 'ghcr.io/example/notebook', false).legacy,
    false,
  );
  assert.throws(
    () => publicationImage(origin, 'ghcr.io/example/core', false),
    /old image package/,
  );
  assert.equal(
    publicationImage(origin, 'ghcr.io/example/core', true).legacy,
    true,
  );
});

await test('read-only checks choose the fixed manifest before the workflow or future policy', () => {
  const origin = 'https://github.com/example/notebook';
  assert.equal(
    diagnosticImage(
      origin,
      'IMAGE: ghcr.io/example/core',
      'ghcr.io/example/old-notebook',
    ).reference,
    'ghcr.io/example/old-notebook',
  );
  assert.equal(
    diagnosticImage(origin, 'IMAGE: ghcr.io/example/notebook').reference,
    'ghcr.io/example/notebook',
  );
  assert.equal(
    diagnosticImage(origin, '').reference,
    'ghcr.io/example/notebook',
  );
  assert.throws(
    () => diagnosticImage(origin, 'IMAGE: ghcr.io/example/core', 'bad'),
    /image address is invalid/,
  );
});
