import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  guideBlocks,
  guidePath,
  readBlock,
  tableCells,
  writeBlock,
} from './guide-reference.ts';

for (const block of guideBlocks)
  await test(`${block.file} holds the generated ${block.name} block`, async () => {
    const text = await readFile(guidePath(block.file), 'utf8');
    const current = readBlock(text, block.name);
    assert.ok(current !== null, `${block.file} has the ${block.name} markers`);
    assert.deepEqual(
      tableCells(current),
      tableCells(block.render()),
      `Run node tools/local/guide-reference.ts --write to update ${block.file}.`,
    );
  });

await test('a block is replaced between its markers only', () => {
  const page = [
    'Before.',
    '<!-- generated:demo:start -->',
    'old',
    '<!-- generated:demo:end -->',
    'After.',
  ].join('\n');
  const written = writeBlock(page, 'demo', '| A |\n| --- |\n| b |');
  assert.match(written, /^Before\.\n/);
  assert.match(written, /\nAfter\.$/);
  assert.deepEqual(tableCells(readBlock(written, 'demo') ?? ''), [
    ['A'],
    ['---'],
    ['b'],
  ]);
  assert.equal(readBlock('no markers', 'demo'), null);
  assert.throws(() => writeBlock('no markers', 'demo', 'x'));
});

await test('table cells ignore padding and keep escaped pipes', () => {
  assert.deepEqual(tableCells('| a  | b \\| c |\n| -- | ---- |'), [
    ['a', 'b \\| c'],
    ['---', '---'],
  ]);
});
