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
  /** Forgets the draft of this device. */
  end: () => void;
};

/**
 * Keeps open words when the person can no longer write in the workspace. The
 * page then removes their field, so `keep` puts them in the queue first, and
 * the recovery copies the queue to a note of the person.
 */
export function useKeptWords(workspaceId: string, keep: () => Promise<void>) {
  const latest = useRef(keep);
  latest.current = keep;
  useEffect(
    () => registerAccessFlush(workspaceId, () => latest.current()),
    [workspaceId],
  );
}

/** Keeps the words of an open task editor. */
export function useKeptDraft(
  workspaceId: string,
  draft: OpenDraft,
  keepNew: (words: { title: string; description: string }) => Promise<unknown>,
) {
  useKeptWords(workspaceId, async () => {
    const { existing, original, line, description, edited, end } = draft;
    if (existing && original) {
      const fields = keptFields(original, line, edited);
      if (fields && !(await existing.keep(original, fields)))
        throw new Error('The words of the task editor are not in the queue.');
    } else {
      const words = keptWords(line, description);
      if (words) await keepNew(words);
    }
    end();
  });
}
