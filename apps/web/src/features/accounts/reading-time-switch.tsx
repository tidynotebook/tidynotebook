import type { ReactNode } from 'react';
import { Switch } from '@tidynotebook/ui';
import { readingTimeShown } from '../../lib/reading-time.ts';
import { useViewSwitch } from '../../app/use-view-switch.ts';

/** This device keeps the choice, so it needs no answer of the server. */
export function ReadingTimeSwitch(): ReactNode {
  return (
    <Switch
      label="Show the reading time"
      hint="Show how long a note takes to read, after its word count. A note of less than 115 words shows no time. This choice is for this device."
      checked={useViewSwitch(readingTimeShown)}
      onChange={readingTimeShown.set}
    />
  );
}
