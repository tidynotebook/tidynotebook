import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  blockWords,
  guideBlocks,
  guidePath,
  readBlock,
  writeBlock,
} from './guide-reference.ts';

for (const block of guideBlocks)
  await test(`${block.file} holds the generated ${block.name} block`, async () => {
    const text = await readFile(guidePath(block.file), 'utf8');
    const current = readBlock(text, block.name);
    assert.ok(current !== null, `${block.file} has the ${block.name} markers`);
    assert.equal(
      blockWords(current),
      blockWords(block.render()),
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
  const written = writeBlock(page, 'demo', '- a\n- b');
  assert.match(written, /^Before\.\n/);
  assert.match(written, /\nAfter\.$/);
  assert.equal(readBlock(written, 'demo'), '\n\n- a\n- b\n\n');
  assert.equal(readBlock('no markers', 'demo'), null);
  assert.throws(() => writeBlock('no markers', 'demo', 'x'));
});

await test('block words ignore the line breaks of the formatter', () => {
  assert.equal(blockWords('\n- a long\n  line\n'), '- a long line');
});
