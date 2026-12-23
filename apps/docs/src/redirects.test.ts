import assert from 'node:assert/strict';
import test from 'node:test';
import { readGuidePage } from './guide.ts';
import { headersFile, redirectProblems, redirectsFile } from './redirects.ts';

const hosted = { base: '/', origin: 'https://docs.example.test' };
const based = { base: '/tidynotebook/', origin: 'https://docs.example.test' };

const pages = new Map(
  [
    readGuidePage('README.md', '# Docs\n\nThe home page.\n'),
    readGuidePage('update.md', '# Update\n\nMove on.\n\n## Go back\n'),
  ].map((page) => [page.file, page]),
);

await test('a page that left the site needs a new address', () => {
  assert.deepEqual(redirectProblems(['update.md'], {}, pages), []);
  assert.deepEqual(redirectProblems(['update.md', 'upgrade.md'], {}, pages), [
    'upgrade.md left the site. Give its new address in movedPages of redirects.ts.',
  ]);
  assert.deepEqual(
    redirectProblems(
      ['update.md', 'upgrade.md'],
      { 'upgrade.md': 'update.md#go-back' },
      pages,
    ),
    [],
  );
});

await test('a new page joins the list, and a new address must exist', () => {
  assert.deepEqual(redirectProblems([], {}, pages), [
    'redirects.ts does not list update.md in servedPages.',
  ]);
  assert.deepEqual(
    redirectProblems(
      ['update.md', 'upgrade.md', 'old.md'],
      {
        'upgrade.md': 'update.md#missing',
        'old.md': 'missing.md',
        'update.md': 'README.md',
        'unlisted.md': 'update.md',
      },
      pages,
    ),
    [
      'upgrade.md moved to update.md#missing, which does not exist.',
      'old.md moved to missing.md, which does not exist.',
      'update.md did not leave the site.',
      'redirects.ts does not list unlisted.md in servedPages.',
    ],
  );
});

await test('a moved page and its Markdown copy each redirect', () => {
  assert.equal(
    redirectsFile(based, { 'upgrade.md': 'update.md#go-back' }),
    [
      '/tidynotebook/upgrade /tidynotebook/update/#user-content-go-back 301',
      '/tidynotebook/upgrade/ /tidynotebook/update/#user-content-go-back 301',
      '/tidynotebook/upgrade.md /tidynotebook/update.md 301',
      '',
    ].join('\n'),
  );
});

await test('a Markdown copy names its page as the canonical address', () => {
  assert.equal(headersFile({ base: '/', origin: null }), null);
  assert.equal(
    headersFile(hosted),
    [
      '/:page.md',
      '  Link: <https://docs.example.test/:page/>; rel="canonical"',
      '',
      '/index.md',
      '  ! Link',
      '  Link: <https://docs.example.test/>; rel="canonical"',
      '',
    ].join('\n'),
  );
});
