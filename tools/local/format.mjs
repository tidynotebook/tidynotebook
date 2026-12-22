/**
 * Runs Prettier over the files of this repository, by name.
 *
 * `prettier --check .` walks the whole tree, and it expands that directory
 * before it applies any ignore file. A local Compose start writes its database
 * under `.data/` as the PostgreSQL service user, so a directory in it is not
 * readable by the person who runs the repository commands, and the walk failed
 * before `.prettierignore` could say anything:
 *
 *     [error] Unable to expand directory: "."
 *     [error] EACCES: permission denied, scandir '<repo>/.data/postgres/18/docker'
 *
 * So the inputs are named instead of walked. The list is what git would track:
 * every file under version control, plus every new file that is not ignored.
 * A directory that `.gitignore` names is therefore never opened, whoever owns
 * it, and a file that a contributor just wrote is still checked.
 *
 * Prettier refuses a symbolic link named explicitly. Pass the tracked target
 * under its own name.
 *
 * Usage: `node tools/local/format.mjs --check` or `node tools/local/format.mjs --write`.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';
import { root, trackedFiles } from '../workspace.mjs';

const [mode, flag, directory] = process.argv.slice(2);
if (
  (mode !== '--check' && mode !== '--write') ||
  (flag !== undefined && (flag !== '--root' || !directory))
) {
  process.stderr.write(
    'Usage: node tools/local/format.mjs <--check|--write> [--root <directory>]\n',
  );
  process.exit(1);
}

const tree = resolve(directory ?? root);
const files = trackedFiles(tree);
if (files.length === 0) {
  process.stderr.write('Tidy Notebook: this tree holds no file to format.\n');
  process.exit(1);
}

// `--ignore-unknown` passes over a file whose kind Prettier does not read, so
// the list can hold every file of the tree without naming the kinds twice.
const run = spawnSync('prettier', [mode, '--ignore-unknown', '--', ...files], {
  cwd: tree,
  stdio: 'inherit',
  shell: false,
});
process.exit(run.status ?? 1);
