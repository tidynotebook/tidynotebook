import { useState } from 'react';
import { createModuleLoad } from '../../lib/module-load.ts';

export type Editors = typeof import('./task-editing.ts');
type Drafts = typeof import('./task-drafts.ts');

let loaded: Editors | null = null;
let loadedDrafts: Drafts | null = null;

/** Loads the code that keeps typed words, with the look which tabs are closed. */
const loadDrafts = createModuleLoad(async () => {
  const drafts = await import('./task-drafts.ts');
  drafts.keepTasksHere();
  await drafts.watchClosedTabs();
  loadedDrafts = drafts;
  return drafts;
});

/** Loads the task editors with the parser, so their fields show at once. */
const loadEditors = createModuleLoad(async () => {
  const [editors, drafts] = await Promise.all([
    import('./task-editing.ts'),
    loadDrafts(),
    import('./parser.ts').then((parser) => parser.prepareTaskParser()),
    // The list needs it after the first save, also with no connection then.
    import('./pending-commands.ts').catch(() => null),
  ]);
  if (!drafts.ok) throw new Error('No code for the drafts.');
  loaded = editors;
  return editors;
});

/** The key of a failure to load, which the next load removes. */
export const editorsKey = 'editors';

/** The code of the full task editors, or `null` until `load` answers it. */
export function useEditors(
  fail: (message: string, key: string) => void,
  settle: (key: string) => void,
) {
  const [editors, setEditors] = useState(loaded);
  const [drafts, setDrafts] = useState(loadedDrafts);
  return {
    editors,
    /** The code that keeps typed words, or `null` until it is loaded. */
    drafts,
    loadDrafts: async (): Promise<Drafts | null> => {
      const answer = await loadDrafts();
      if (!answer.ok) return null;
      setDrafts(answer.value);
      return answer.value;
    },
    /** Answers `null` after a failure, which the page states. */
    async load(): Promise<Editors | null> {
      const answer = await loadEditors();
      if (answer.ok) {
        setEditors(answer.value);
        setDrafts(loadedDrafts);
        settle(editorsKey);
        return answer.value;
      }
      fail(
        'The task editor could not load. Check the connection and press Enter to try again.',
        editorsKey,
      );
      return null;
    },
  };
}
