import assert from 'node:assert/strict';
import test from 'node:test';
import { codeLanguages } from '@tidynotebook/markdown';
import { codeLanguageRows } from './code-language-rows.ts';

await test('the menu has plain text and each language once, by name', () => {
  const rows = codeLanguageRows({ current: 'cpp', plain: false });
  assert.equal(rows.length, codeLanguages.length + 1);
  assert.deepEqual(
    rows.slice(0, 4).map(({ label }) => label),
    ['Plain text', 'C', 'C#', 'C++'],
  );
  assert.deepEqual(
    rows.filter(({ selected }) => selected).map(({ name }) => name),
    ['cpp'],
  );
  assert.equal(
    codeLanguageRows({ current: null, plain: true })[0]?.selected,
    true,
  );
});

await test('a row has each short name that a fence can have', () => {
  const rows = codeLanguageRows({ current: null, plain: false });
  for (const [short, name] of [
    ['js', 'javascript'],
    ['ts', 'typescript'],
    ['py', 'python'],
    ['sh', 'shell'],
    ['yml', 'yaml'],
    ['c++', 'cpp'],
    ['rs', 'rust'],
  ] as const)
    assert.deepEqual(
      rows
        .filter(({ keywords }) => keywords.includes(short))
        .map((row) => row.name),
      [name],
    );
});
