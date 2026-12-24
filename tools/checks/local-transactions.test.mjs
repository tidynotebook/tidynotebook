import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parseSync, Visitor } from 'oxc-parser';
import { root, trackedFiles } from '../workspace.mjs';

/**
 * The Dexie transactions of one source, and the lines of those whose function
 * is not an `async` function that the call states itself.
 *
 * @param {string} file
 * @param {string} text
 */
function transactionsOf(file, text) {
  let count = 0;
  /** @type {number[]} */
  const wrong = [];
  new Visitor({
    CallExpression({ callee, arguments: values, start }) {
      if (
        callee.type !== 'MemberExpression' ||
        callee.property.type !== 'Identifier' ||
        callee.property.name !== 'transaction' ||
        callee.object.type !== 'Identifier' ||
        callee.object.name !== 'db'
      )
        return;
      count += 1;
      const scope = values.at(-1);
      if (
        (scope?.type !== 'ArrowFunctionExpression' &&
          scope?.type !== 'FunctionExpression') ||
        !scope.async
      )
        wrong.push(text.slice(0, start).split('\n').length);
    },
  }).visit(parseSync(file, text).program);
  return { count, wrong };
}

await test('the check finds a transaction whose function is not async', () => {
  const text = `
    db.transaction('r', [tables.files], () => tables.files.count());
    db.transaction('r', [tables.files], async () => tables.files.count());
    db.transaction('r', [tables.files], read);
  `;
  assert.deepEqual(transactionsOf('store.ts', text), {
    count: 3,
    wrong: [2, 4],
  });
});

await test('each transaction of the local store has an async function', () => {
  let found = 0;
  for (const file of trackedFiles(root)) {
    if (!/^packages\/storage-browser\/src\/.*\.ts$/.test(file)) continue;
    if (file.endsWith('.test.ts')) continue;
    const text = readFileSync(join(root, file), 'utf8');
    const { count, wrong } = transactionsOf(file, text);
    found += count;
    assert.deepEqual(
      wrong,
      [],
      `${file} has a db.transaction with no async function at these lines. Another transaction can then end before its last write.`,
    );
  }
  assert.notEqual(found, 0);
});
