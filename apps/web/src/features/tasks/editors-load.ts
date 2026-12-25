import { useState } from 'react';
import { createModuleLoad } from '../../lib/module-load.ts';

export type Editors = typeof import('./task-editing.ts');

let loaded: Editors | null = null;

/** Loads the task editors with the parser, so their fields show at once. */
const loadEditors = createModuleLoad(async () => {
  const [editors] = await Promise.all([
    import('./task-editing.ts'),
    import('./parser.ts').then((parser) => parser.prepareTaskParser()),
    // The list needs it after the first save, also with no connection then.
    import('./pending-commands.ts').catch(() => null),
  ]);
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
  return {
    editors,
    /** Answers `null` after a failure, which the page states. */
    async load(): Promise<Editors | null> {
      const answer = await loadEditors();
      if (answer.ok) {
        setEditors(answer.value);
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
