import {
  Card,
  ComputerIcon,
  ListRow,
  SectionHeading,
  Stack,
} from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { deviceName } from '../../lib/sessions.ts';

/** The device that the person uses now. It has no action here. */
export function ThisDevice({
  userAgent,
}: {
  readonly userAgent: string | null;
}): ReactNode {
  return (
    <Stack gap={2}>
      <SectionHeading label={<>This device</>} divider />
      <Card as="ul" responsive aria-label="This device">
        <ListRow
          leading={<ComputerIcon />}
          label={deviceName(userAgent)}
          help="To sign out of this device, use the account menu."
        />
      </Card>
    </Stack>
  );
}
