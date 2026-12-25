import { createModuleLoad } from '../../lib/module-load.ts';
import { prepareTaskParser } from './parser.ts';

type Editors = typeof import('./task-list-editors.tsx');

export const editorLoadFailure =
  'The task editor could not load. Check the connection and try again.';

let loaded: Editors | null = null;

/** The task editors, when their code is there. */
export const loadedEditors = (): Editors | null => loaded;

/** Loads the task editors with the parser, so their fields show at once. */
export const loadEditors = createModuleLoad(async () => {
  const [editors] = await Promise.all([
    import('./task-list-editors.tsx'),
    prepareTaskParser(),
  ]);
  loaded = editors;
  return editors;
});
