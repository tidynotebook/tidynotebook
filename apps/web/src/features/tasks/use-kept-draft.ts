import { useEffect, useRef } from 'react';
import type { Task } from '@tidynotebook/core';
import { registerAccessFlush } from '../../lib/workspace-recovery.ts';
import { keptFields, keptWords, type EditFields } from './inline-edit.ts';

type OpenDraft = {
  /** The task that the editor changes, or nothing for a new task. */
  existing:
    { keep: (seen: Task, fields: EditFields) => Promise<boolean> } | undefined;
  original: Task | undefined;
  line: string;
  description: string;
  edited: EditFields | undefined;
};

/**
 * Keeps the words of an open task editor when the person can no longer write
 * in the workspace. The page then removes the editor, so its words go to the
 * queue first, and the recovery copies the queue to a note of the person.
 */
export function useKeptDraft(
  workspaceId: string,
  draft: OpenDraft,
  keepNew: (words: { title: string; description: string }) => Promise<unknown>,
) {
  const keep = async () => {
    const { existing, original, line, description, edited } = draft;
    if (existing && original) {
      const fields = keptFields(original, line, edited);
      if (fields && !(await existing.keep(original, fields)))
        throw new Error('The words of the task editor are not in the queue.');
    } else {
      const words = keptWords(line, description);
      if (words) await keepNew(words);
    }
  };
  const latest = useRef(keep);
  latest.current = keep;
  useEffect(
    () => registerAccessFlush(workspaceId, () => latest.current()),
    [workspaceId],
  );
}
