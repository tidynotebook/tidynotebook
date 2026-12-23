import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MarkdownLimitError,
  markdownLimits,
  rewriteRelativeReferences,
} from '@tidynotebook/markdown';
import {
  checkNote,
  parseSearchableNote,
  rewriteMovedReferences,
  workerNoteLength,
} from './note-parser.ts';
import { searchableNote } from './search-text.ts';

const line = '- [ ] Read **the** [plan](Plan.md) and `code` 😀\n';
const small = line.repeat(3);
const large = `# Launch\n\n${line.repeat(Math.ceil(workerNoteLength / line.length) + 1)}`;

await test('a small and a large note give the search text and the links of the one parse', async () => {
  for (const text of [small, large])
    assert.deepEqual(
      await parseSearchableNote(text, 'plans/Launch.md'),
      searchableNote(text, 'plans/Launch.md'),
    );
});

await test('a rewrite after a move is the same in the worker', async () => {
  const moved = new Map([['plans/Plan.md', 'done/Plan.md']]);
  assert.deepEqual(
    await rewriteMovedReferences(large, 'plans/Launch.md', moved),
    rewriteRelativeReferences(large, 'plans/Launch.md', moved),
  );
});

await test('a large note over a limit keeps its refusal, and the worker takes the next note', async () => {
  const deep = `${'<div>'.repeat(5000)}x\n`;
  assert.ok(deep.length >= workerNoteLength);
  const refused = checkNote(deep);
  const next = parseSearchableNote(large, 'Launch.md');
  await assert.rejects(
    refused,
    (error: unknown) =>
      error instanceof MarkdownLimitError &&
      error.reason === 'nesting-depth' &&
      error.limit === markdownLimits.maxNestingDepth,
  );
  assert.deepEqual(await next, searchableNote(large, 'Launch.md'));
});

await test('the main thread continues while the worker parses', async () => {
  let turns = 0;
  const timer = setInterval(() => (turns += 1), 5);
  await checkNote(line.repeat(Math.floor(500_000 / line.length)));
  clearInterval(timer);
  assert.ok(turns >= 5);
});
