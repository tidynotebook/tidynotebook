import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path/posix';
import test from 'node:test';
import { parseSync } from 'oxc-parser';
import { root } from '../workspace.mjs';
import shared from './shared-paths.json' with { type: 'json' };

/** @param {string[]} patterns */
const filesOf = (patterns) =>
  execFileSync('git', ['ls-files', '-z', '--', ...patterns], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);

await test('each shared path has a file', () => {
  for (const path of shared.paths)
    assert.notEqual(
      filesOf([path]).length,
      0,
      `Other repositories take ${path} from here. Keep a file at this path.`,
    );
});

await test('a shared file imports only shared files', () => {
  const files = new Set(filesOf(shared.paths));
  for (const file of files) {
    if (!/\.(?:mjs|tsx?)$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
    const { module } = parseSync(file, readFileSync(join(root, file), 'utf8'));
    for (const { moduleRequest } of module.staticImports)
      if (moduleRequest.value.startsWith('.'))
        assert.ok(
          files.has(join(dirname(file), moduleRequest.value)),
          `${file} imports ${moduleRequest.value}, which is not in tools/checks/shared-paths.json.`,
        );
  }
});
