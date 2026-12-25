import type { ReactNode } from 'react';
import type { ListSpacing } from '@tidynotebook/core';
import {
  Card,
  Notice,
  SectionHeading,
  Segment,
  SegmentedControl,
  Stack,
} from '@tidynotebook/ui';
import { FolderCountsSwitch } from './folder-counts-switch.tsx';
import { SettingRow } from './settings-section.tsx';
import { ThemeSettings } from './theme-settings.tsx';
import { useDisplaySettings } from './use-display-settings.ts';

const spacings: readonly {
  readonly value: ListSpacing;
  readonly name: string;
}[] = [
  { value: 'compact', name: 'Compact' },
  { value: 'standard', name: 'Standard' },
  { value: 'roomy', name: 'Roomy' },
];

const spacingMembers = ['listSpacing'] as const;

function ListSettings(): ReactNode {
  const { display, problem, choose } = useDisplaySettings(spacingMembers);
  return (
    <Stack gap={2}>
      <SectionHeading label="Lists" divider />
      <Card responsive>
        {/* A row on a touch screen keeps the size of a finger. */}
        <div className="coarse:hidden">
          <SettingRow
            label="Space between rows"
            help="In the sidebar, the notes and the tasks."
          >
            <SegmentedControl label="Space between rows">
              {spacings.map(({ value, name }) => (
                <Segment
                  key={value}
                  pressed={display.listSpacing === value}
                  onClick={() => choose({ listSpacing: value })}
                >
                  {name}
                </Segment>
              ))}
            </SegmentedControl>
          </SettingRow>
        </div>
        <FolderCountsSwitch />
      </Card>
      {problem === null ? null : <Notice tone="problem" message={problem} />}
    </Stack>
  );
}

/** The colours of the app and the space in its lists. */
export function AppearanceSettings(): ReactNode {
  return (
    <Stack gap={6}>
      <ThemeSettings />
      <ListSettings />
    </Stack>
  );
}
