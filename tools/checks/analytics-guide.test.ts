import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { analyticsEventTable } from '../../packages/core/src/analytics/docs-table.ts';

const guide = new URL('../../docs/guide/analytics.md', import.meta.url);

/** The cells of each table row, so Prettier column padding does not count. */
function cells(table: string): string[][] {
  return table
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((cell) => cell.trim().replace(/^-+$/, '---')),
    );
}

await test('the analytics guide lists the catalog', async () => {
  const text = await readFile(guide, 'utf8');
  const section =
    /<!-- analytics-events:start -->([\s\S]*)<!-- analytics-events:end -->/.exec(
      text,
    );
  assert.ok(section?.[1] !== undefined, 'the guide has the event markers');
  assert.deepEqual(
    cells(section[1]),
    cells(analyticsEventTable()),
    'Replace the table between the markers with the output of `analyticsEventTable()`. The guide names the command.',
  );
});
