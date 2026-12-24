import { useState } from 'react';
import type { InputRange, TaskParseContext } from '@tidynotebook/core';
import { keptRanges } from './inline-edit.ts';

/** The choices that belong to words of the task line. They move with them. */
export type LineRanges = {
  assigneeChoices: NonNullable<TaskParseContext['assigneeChoices']>;
  /** Words that look like a date or a repeat, kept as text by the person. */
  plain: readonly InputRange[];
};

export function useLineRanges(kept: LineRanges | undefined) {
  const [ranges, setRanges] = useState<LineRanges>(
    () => kept ?? { assigneeChoices: [], plain: [] },
  );
  return {
    ranges,
    choose: (choice: LineRanges['assigneeChoices'][number]) =>
      setRanges({
        ...ranges,
        assigneeChoices: [
          ...ranges.assigneeChoices.filter(
            ({ start }) => start !== choice.start,
          ),
          choice,
        ],
      }),
    clearChoices: () => setRanges({ ...ranges, assigneeChoices: [] }),
    keep: ({ start, end }: InputRange) =>
      setRanges({ ...ranges, plain: [...ranges.plain, { start, end }] }),
    move: (before: string, after: string) =>
      setRanges({
        assigneeChoices: keptRanges(ranges.assigneeChoices, before, after),
        plain: keptRanges(ranges.plain, before, after),
      }),
  };
}
