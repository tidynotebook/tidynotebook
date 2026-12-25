/** The rename that runs, the renames of the last days, and their undo. */
import { useState, type ReactNode } from 'react';
import {
  Button,
  Inline,
  Meter,
  Notice,
  SectionHeading,
  Stack,
} from '@tidynotebook/ui';
import type { TagRename } from '@tidynotebook/api-client';
import {
  actionOf,
  isOpen,
  progressOf,
  progressText,
  renameText,
  undoUntilText,
} from '../../lib/tag-rename.ts';
import { RenameExceptions } from './rename-exceptions.tsx';
import type { TagRenames } from './use-tag-renames.ts';

const firstShown = 3;

/** One rename: what happened, its progress, and what the person can do. */
export function RenameStatus({
  rename,
  renames,
  workspaceId,
}: {
  readonly rename: TagRename;
  readonly renames: TagRenames;
  readonly workspaceId: string;
}): ReactNode {
  const { mayRename, online, working, stopped, failure, run } = renames;
  const { renameId, from, to, state } = rename;
  const open = isOpen(rename);
  const mine = working === renameId;
  const { done, all } = progressOf(rename);
  const undoable = state === 'renaming' || state === 'renamed';
  const busy =
    !online ||
    (renames.open !== undefined && renames.open.renameId !== renameId);
  return (
    <Stack gap={3}>
      <Notice
        tone={open || state === 'undone' ? 'info' : 'success'}
        message={
          <>
            {renameText(rename, mine || !stopped)}
            {undoable && !open
              ? ` You can undo this until ${undoUntilText(rename.undoUntil)}.`
              : null}
          </>
        }
      >
        {mayRename && open && stopped && !mine ? (
          <Button
            variant="secondary"
            size="compact"
            disabled={busy}
            onClick={() => run(rename, actionOf(rename))}
          >
            Continue
          </Button>
        ) : null}
        {mayRename && undoable ? (
          <Button
            variant="secondary"
            size="compact"
            disabled={busy}
            label={`Undo the rename of #${from} to #${to}`}
            onClick={() => run(rename, 'undo')}
          >
            Undo
          </Button>
        ) : null}
      </Notice>
      {open ? (
        <Meter
          kind="progress"
          label={`Notes of the rename of #${from}`}
          value={done}
          max={Math.max(all, 1)}
          text={progressText(rename)}
        />
      ) : null}
      {failure?.renameId === renameId ? (
        <Notice tone="problem" message={failure.message} />
      ) : null}
      {open ? null : (
        <RenameExceptions
          key={state}
          rename={rename}
          workspaceId={workspaceId}
        />
      )}
    </Stack>
  );
}

/** The renames that can still be undone, for the page of all tags. */
export function RecentRenames({
  renames,
  workspaceId,
}: {
  readonly renames: TagRenames;
  readonly workspaceId: string;
}): ReactNode {
  const [all, setAll] = useState(false);
  const list = renames.renames ?? [];
  if (list.length === 0) return null;
  return (
    <Stack
      as="section"
      gap={2}
      className="ui-section"
      aria-labelledby="tag-renames"
    >
      <SectionHeading id="tag-renames" label="Renamed tags" />
      <Stack gap={4}>
        {(all ? list : list.slice(0, firstShown)).map((rename) => (
          <RenameStatus
            key={rename.renameId}
            rename={rename}
            renames={renames}
            workspaceId={workspaceId}
          />
        ))}
      </Stack>
      {all || list.length <= firstShown ? null : (
        <Inline>
          <Button
            variant="secondary"
            size="compact"
            onClick={() => setAll(true)}
          >
            Show all renamed tags
          </Button>
        </Inline>
      )}
    </Stack>
  );
}
