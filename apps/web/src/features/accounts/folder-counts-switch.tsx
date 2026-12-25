import type { ReactNode } from 'react';
import { Switch } from '@tidynotebook/ui';
import { useViewSwitch } from '../../app/use-view-switch.ts';
import { folderCountsShown } from '../../lib/folder-counts.ts';

/** This device keeps the choice, so it needs no answer of the server. */
export function FolderCountsSwitch(): ReactNode {
  return (
    <Switch
      label="Show the number of notes in folders"
      hint="In the sidebar, with the notes of the folders below. This choice is for this device."
      checked={useViewSwitch(folderCountsShown)}
      onChange={folderCountsShown.set}
    />
  );
}
