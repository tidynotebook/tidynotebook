import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import test from 'node:test';
import { localBacklinks } from './local-backlinks.ts';
import type { LocalSearchFile } from './note-index.ts';

/** One local row, with the identifier and the revision a store would give. */
function file(fileId: string, path: string, text: string): LocalSearchFile {
  return { fileId, path, revisionId: `${fileId}-rev`, text };
}

/** The paths of the answer, or a marker when the device has no answer. */
function paths(found: readonly { path: string }[] | null): readonly string[] {
  return found === null ? ['<no answer>'] : found.map((item) => item.path);
}

await test('a plain relative link makes a backlink', async () => {
  const found = await localBacklinks('target', [
    file('target', 'imported/friend.md', '# Friend\n'),
    file('source', 'plan.md', '[Friend](imported/friend.md)\n'),
    file('other', 'diary.md', 'Nothing here.\n'),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('the decomposed spelling of a name makes a backlink', async () => {
  // The stored path keeps the composed form. The body writes the same name
  // with a combining accent, which the resolver composes before it compares.
  const composed = 'caf\u00e9.md';
  const decomposed = 'cafe\u0301.md';
  const found = await localBacklinks('target', [
    file('target', composed, '# Cafe\n'),
    file('source', 'plan.md', `[Cafe](${decomposed})\n`),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('the canonical percent encoded name makes a backlink', async () => {
  const found = await localBacklinks('target', [
    file('target', 'team notes.md', '# Team\n'),
    file('source', 'plan.md', '[Team](team%20notes.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('a name hidden behind any escape makes a backlink', async () => {
  // `%65` is `e`. No scan of the name finds this body, so the percent sign
  // sends it to the parse and the resolver decodes the destination.
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('source', 'plan.md', '[Friend](fri%65nd.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('a name in prose is not a link', async () => {
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('source', 'plan.md', 'Read friend.md one day.\n'),
  ]);
  deepStrictEqual(paths(found), []);
});

await test('a link to another folder with the same name is not a backlink', async () => {
  const found = await localBacklinks('target', [
    file('target', 'work/friend.md', '# Friend\n'),
    file('source', 'plan.md', '[Friend](home/friend.md)\n'),
  ]);
  deepStrictEqual(paths(found), []);
});

await test('a relative link from a folder resolves to the target', async () => {
  const found = await localBacklinks('target', [
    file('target', 'work/friend.md', '# Friend\n'),
    file('source', 'work/notes/plan.md', '[Friend](../friend.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['work/notes/plan.md']);
});

await test('the device has no answer for a note it does not hold', async () => {
  const found = await localBacklinks('missing', [
    file('source', 'plan.md', '[Friend](friend.md)\n'),
  ]);
  strictEqual(found, null);
});

await test('a known path resolves links in drafts even without the target body', async () => {
  const source = file('source', 'plan.md', '[Friend](friend.md)\n');
  deepStrictEqual(
    paths(
      await localBacklinks('target', [source], { acceptedPath: 'friend.md' }),
    ),
    ['plan.md'],
  );
  const renamed = file('target', 'new-name.md', 'Friend');
  deepStrictEqual(
    paths(
      await localBacklinks('target', [source, renamed], {
        acceptedPath: 'friend.md',
      }),
    ),
    [],
  );
});

await test('a link reference definition makes a backlink', async () => {
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('source', 'plan.md', 'See [friend][a].\n\n[a]: friend.md\n'),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('the last state of a file wins, so a draft can add a link', async () => {
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('source', 'plan.md', 'Nothing yet.\n'),
    file('source', 'plan.md', '[Friend](friend.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('the last state of a file wins, so a draft can remove a link', async () => {
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('source', 'plan.md', '[Friend](friend.md)\n'),
    file('source', 'plan.md', 'Nothing now.\n'),
  ]);
  deepStrictEqual(paths(found), []);
});

await test('the answer is ordered by path, as the server index is', async () => {
  const link = '[Friend](friend.md)\n';
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('b', 'b.md', link),
    file('a', 'a.md', link),
    file('c', 'c.md', link),
  ]);
  deepStrictEqual(paths(found), ['a.md', 'b.md', 'c.md']);
});

await test('an external address and an attachment are not backlinks', async () => {
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file(
      'source',
      'plan.md',
      '[Friend](https://example.test/friend.md)\n\n![x](images/friend.md.png)\n',
    ),
  ]);
  deepStrictEqual(paths(found), []);
});

await test('a body the parser refuses does not stop the answer', async () => {
  // The shared parser refuses a document above one mebibyte. The filter sends
  // this one to the parse, because it holds the name, and the derivation
  // states the rest of its answer instead of failing.
  const huge = `[Friend](friend.md)\n${'a'.repeat(1024 * 1024 + 1)}`;
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '# Friend\n'),
    file('huge', 'huge.md', huge),
    file('source', 'plan.md', '[Friend](friend.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['plan.md']);
});

await test('a note that links to itself is listed, as the server index lists it', async () => {
  const found = await localBacklinks('target', [
    file('target', 'friend.md', '[Itself](friend.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['friend.md']);
});

await test('a name behind a percent escape and a character reference is found', async () => {
  const found = await localBacklinks('target', [
    file('target', 'R&D plan.md', '# Plan\n'),
    file('escaped', 'a.md', '[Plan](R%26D%20plan.md)\n'),
    file('reference', 'b.md', '[Plan](R&amp;D%20plan.md)\n'),
    file('backslash', 'c.md', '[Plan](R\\&D%20plan\\.md)\n'),
  ]);
  deepStrictEqual(paths(found), ['a.md', 'b.md', 'c.md']);
});

await test('other work goes on between the notes, and can stop the search', async () => {
  const source = '[Friend](friend.md)\n'.repeat(200);
  const files = [
    file('target', 'friend.md', '# Friend\n'),
    ...Array.from({ length: 400 }, (_, index) =>
      file(`source-${String(index)}`, `plan-${String(index)}.md`, source),
    ),
  ];
  const stop = new AbortController();
  const search = localBacklinks('target', files, { signal: stop.signal });
  setTimeout(() => {
    stop.abort();
  }, 0);
  await rejects(search, { name: 'AbortError' });
});
