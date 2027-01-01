import type { ParseIssue } from '@tidynotebook/core';
import { Notice } from '@tidynotebook/ui';
import { taskDescriptionLimit, taskNameLimit } from '../../lib/task-limits.ts';

/** States the length of a text from 90 % of its limit. */
function LengthNote({
  name,
  length,
  limit,
}: {
  name: string;
  length: number;
  limit: number;
}) {
  if (length < limit * 0.9) return null;
  const most = limit.toLocaleString('en');
  return (
    <>
      <p className="text-secondary text-muted">
        {length.toLocaleString('en')} of {most} characters in the {name}
      </p>
      {length > limit && (
        <Notice
          tone="problem"
          message={`The ${name} can have ${most} characters at most. Make it shorter to save the task.`}
        />
      )}
    </>
  );
}

/** The length of the name and the description, when one is near its limit. */
export function LengthNotes({
  name,
  description,
}: {
  name: string;
  description: string;
}) {
  return (
    <>
      <LengthNote name="name" length={name.length} limit={taskNameLimit} />
      <LengthNote
        name="description"
        length={description.length}
        limit={taskDescriptionLimit}
      />
    </>
  );
}

/** What the words of the line cannot set. The choice of a member is a menu. */
export function LineIssues({ issues }: { issues: readonly ParseIssue[] }) {
  return issues
    .filter((issue) => issue.reason !== 'ambiguous_member')
    .map((issue) => (
      <p key={issue.start} className="text-secondary text-muted">
        {issue.reason === 'invalid_repeat'
          ? 'The repeat rule has no deadline in this period.'
          : 'One part conflicts with another part.'}
      </p>
    ));
}
