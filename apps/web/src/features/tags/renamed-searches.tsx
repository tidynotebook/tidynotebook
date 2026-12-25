import { useState, type ReactNode } from 'react';
import { Button, Notice } from '@tidynotebook/ui';
import { searchChanges, type TagStep } from '../../lib/renamed-tag-searches.ts';
import { useFavourites } from '../../shell/favourites-context.ts';

/** Offers to change the saved searches that look for a tag by its old name. */
export function RenamedSearches({
  step,
  onChanged,
}: {
  readonly step: TagStep;
  /** The button goes away with the press, so the focus needs a place. */
  readonly onChanged: () => void;
}): ReactNode {
  const { list, change } = useFavourites();
  const changes = searchChanges(list, step);
  const count = changes.length;
  const [changed, setChanged] = useState(0);
  if (count === 0)
    return changed === 0 ? null : (
      <Notice
        tone="success"
        message={
          changed === 1
            ? `The saved search uses #${step.to} now.`
            : `The saved searches use #${step.to} now.`
        }
      />
    );
  const action = count === 1 ? 'Change it' : 'Change them';
  return (
    <Notice
      tone="info"
      message={
        count === 1
          ? `1 of your saved searches uses #${step.from}.`
          : `${count.toLocaleString('en')} of your saved searches use #${step.from}.`
      }
    >
      <Button
        variant="secondary"
        size="compact"
        label={`${action} to #${step.to}`}
        onClick={() => {
          onChanged();
          setChanged(count);
          change(changes);
        }}
      >
        {action}
      </Button>
    </Notice>
  );
}
