/**
 * Divides the generated client in the calls of the start and the later calls.
 *
 * The browser loads a module as a whole, so one file with every call gives the
 * calls of the settings, the import and the other late pages to each start.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * The calls that the first screen of a workspace needs, and those of the frame
 * around it. A call that is not here still works on the first screen, but the
 * start then loads all later calls.
 */
export const startCalls: readonly string[] = [
  'commitChangeset',
  'completeTask',
  'createTask',
  'createWorkspace',
  'deleteWorkspace',
  'emptyTaskTrash',
  'exportNote',
  'getAccount',
  'getDailyNoteSettings',
  'getFile',
  'getSetupStatus',
  'getTemplateSettings',
  'listFiles',
  'listMyWorkspaceInvites',
  'listTasks',
  'listWorkspaceMembers',
  'listWorkspaces',
  'openAccountPortal',
  'reopenTask',
  'restoreFile',
  'restoreTask',
  'signOut',
  'trashTask',
  'updateDailyNoteSettings',
  'updatePreferences',
  'updateTask',
  'updateTemplateSettings',
  'updateWorkspace',
  'updateWorkspaceIcon',
];

/** The start of one call with its comment, as Hey API writes it. */
const callStart = /^\/\*\*\n(?: \*.*\n)+export const (\w+) = /gm;

const namedImport = /^(import (?:type )?)\{ (.*) \}( from .*;)\n/gm;

/** The imports of `head` that `body` uses. */
function usedImports(head: string, body: string): string {
  const words = new Set(body.match(/\w+/g));
  return head.replace(
    namedImport,
    (_, start: string, names: string, end: string) => {
      const used = names
        .split(', ')
        .filter((name) => words.has(name.split(' ').at(-1) ?? ''));
      return used.length === 0 ? '' : `${start}{ ${used.join(', ')} }${end}\n`;
    },
  );
}

/** The two files that hold the calls of one generated file. */
export function divideCalls(
  source: string,
  start: readonly string[] = startCalls,
): { readonly start: string; readonly later: string } {
  const calls = [...source.matchAll(callStart)].map(
    ({ index, 1: name = '' }, at, all) => ({
      name,
      text: source.slice(index, all[at + 1]?.index).trimEnd(),
    }),
  );
  const names = calls.map(({ name }) => name);
  const written = source.match(/^export const /gm)?.length ?? 0;
  if (written !== calls.length)
    throw new Error('The generated client has a call of an unknown form.');
  const unknown = start.filter((name) => !names.includes(name));
  if (unknown.length > 0)
    throw new Error(`The client has no call ${unknown.join(', ')}.`);
  const bodyOf = (isStart: boolean): string =>
    `${calls
      .filter(({ name }) => start.includes(name) === isStart)
      .map(({ text }) => text)
      .join('\n\n')}\n`;
  const optionsAt = source.indexOf('export type Options<');
  const imports = source.slice(0, optionsAt);
  const options = source.slice(optionsAt, source.search(callStart));
  const first = options + bodyOf(true);
  const later = bodyOf(false);
  return {
    start: usedImports(imports, first) + first,
    later: `${usedImports(imports, later).trimEnd()}\nimport type { Options } from './sdk.gen.ts';\n\n${later}`,
  };
}

/** Divides the calls of the client in `directory`, and its index. */
export async function writeDividedCalls(directory: string): Promise<void> {
  const file = resolve(directory, 'sdk.gen.ts');
  const divided = divideCalls(await readFile(file, 'utf8'));
  await writeFile(file, divided.start, 'utf8');
  await writeFile(resolve(directory, 'later.gen.ts'), divided.later, 'utf8');
  const indexFile = resolve(directory, 'index.ts');
  const index = await readFile(indexFile, 'utf8');
  await writeFile(
    indexFile,
    index.replace(
      /^export \{ (.*) \} from '\.\/sdk\.gen\.ts';$/m,
      (_, names: string) => {
        const all = names.split(', ');
        const isStart = (name: string): boolean =>
          startCalls.includes(name) || name.startsWith('type ');
        return [
          `export { ${all.filter((name) => !isStart(name)).join(', ')} } from './later.gen.ts';`,
          `export { ${all.filter(isStart).join(', ')} } from './sdk.gen.ts';`,
        ].join('\n');
      },
    ),
    'utf8',
  );
}
