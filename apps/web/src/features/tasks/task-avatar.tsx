import { workspacePresenceColor } from '@tidynotebook/core';
import { PresenceAvatar } from '@tidynotebook/ui';
import { initialOf } from '../../lib/initial.ts';

export function TaskAvatar({
  name,
  slot = 0,
  compact = false,
}: {
  readonly name: string;
  readonly slot?: number | undefined;
  readonly compact?: boolean;
}) {
  return (
    <PresenceAvatar
      slot={slot}
      color={workspacePresenceColor(slot)}
      compact={compact}
      calm
    >
      {initialOf(name)}
    </PresenceAvatar>
  );
}
