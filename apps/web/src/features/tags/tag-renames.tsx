/** The rename that runs, the renames of the last days, and their undo. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
  type RenameAction,
} from '../../lib/tag-rename.ts';
import { isSettledUndo, tagStepOf } from '../../lib/renamed-tag-searches.ts';
import { useFavourites } from '../../shell/favourites-context.ts';
import { RenameExceptions } from './rename-exceptions.tsx';
import { RenamedSearches } from './renamed-searches.tsx';
import type { TagRenames } from './use-tag-renames.ts';

const firstShown = 3;

/** One rename: what happened, its progress, and what the person can do. */
export function RenameStatus({
  rename,
  renames,
  workspaceId,
  tags,
  takesFocus = false,
  onSearchesChanged,
}: {
  readonly rename: TagRename;
  readonly renames: TagRenames;
  readonly workspaceId: string;
  /** The keys of all tags in the notes, or `null` when they are not known. */
  readonly tags: readonly string[] | null;
  /** The page shows the result of a start, so its message gets the focus. */
  readonly takesFocus?: boolean;
  readonly onSearchesChanged?: () => void;
}): ReactNode {
  const { mayRename, online, working, stopped, failure, run } = renames;
  const { started, settle } = renames;
  const { renameId, from, to, state } = rename;
  const box = useRef<HTMLDivElement>(null);
  const focuses = takesFocus && started === renameId;
  useEffect(() => {
    if (!focuses) return;
    box.current?.focus();
    settle();
  }, [focuses, settle]);
  // The button goes away with the click, and the focus would go with it.
  const go = (action: RenameAction): void => {
    box.current?.focus();
    run(rename, action);
  };
  const open = isOpen(rename);
  const step = tagStepOf(rename, renames.renames ?? [], {
    mine: renames.mine.has(renameId),
    tags,
  });
  const mine = working === renameId;
  const { done, all } = progressOf(rename);
  const undoable = state === 'renaming' || state === 'renamed';
  const busy = renames.open !== undefined && renames.open.renameId !== renameId;
  return (
    <Stack
      gap={3}
      ref={box}
      role="group"
      tabIndex={-1}
      aria-label={`Rename of #${from} to #${to}`}
    >
      <Notice
        tone={open || state === 'undone' ? 'info' : 'success'}
        message={
          <>
            {renameText(rename, mine ? 'here' : stopped ? 'nobody' : 'other')}
            {mayRename && undoable && !open
              ? ` You can undo this until ${undoUntilText(rename.undoUntil)}.`
              : null}
          </>
        }
      >
        {mayRename && open && stopped && !mine ? (
          <Button
            variant="secondary"
            size="compact"
            busy={busy}
            disabled={!online}
            onClick={() => go(actionOf(rename))}
          >
            Continue
          </Button>
        ) : null}
        {mayRename && undoable ? (
          <Button
            variant="secondary"
            size="compact"
            busy={busy}
            disabled={!online}
            label={`Undo the rename of #${from} to #${to}`}
            onClick={() => go('undo')}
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
      {step === null ? null : (
        <RenamedSearches
          key={step.to}
          step={step}
          onChanged={() => {
            onSearchesChanged?.();
            box.current?.focus();
          }}
        />
      )}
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
  tags,
}: {
  readonly renames: TagRenames;
  readonly workspaceId: string;
  readonly tags: readonly string[] | null;
}): ReactNode {
  const [all, setAll] = useState(false);
  const { list: favourites } = useFavourites();
  /** The renames whose message stays after a press of its button. */
  const [kept, setKept] = useState<readonly string[]>([]);
  const known = renames.renames ?? [];
  const list = known.filter(
    (rename) =>
      renames.mine.has(rename.renameId) ||
      kept.includes(rename.renameId) ||
      !isSettledUndo(rename, known, tags, favourites),
  );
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
            tags={tags}
            onSearchesChanged={() => setKept([...kept, rename.renameId])}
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
