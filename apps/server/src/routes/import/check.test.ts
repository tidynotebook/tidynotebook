import assert from 'node:assert/strict';
import test from 'node:test';
import { InvalidContentError } from '../../plugins/problem.ts';
import { checkPlainText } from './check.ts';

await test('a note that is not UTF-8 text is refused by its name', () => {
  const text = Buffer.from('# Plan', 'utf16le').toString('utf8');
  assert.throws(
    () => checkPlainText(text, 'Work/Plan.md'),
    (error) =>
      error instanceof InvalidContentError &&
      error.message ===
        'The note "Work/Plan" in the zip file is not plain UTF-8 text. Save it as UTF-8, then import again.',
  );
  checkPlainText('# Plan\n\nBuy milk 🥛\n', 'Work/Plan.md');
});
