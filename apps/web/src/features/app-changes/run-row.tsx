import { useRef, type ReactNode } from 'react';
import {
  Button,
  ChevronDownIcon,
  ChevronRightIcon,
  Inset,
  ListRow,
  rowClassName,
} from '@tidynotebook/ui';
import {
  runName,
  runText,
  type AppRun,
  type AppRunState,
} from '../../lib/app-changes.ts';
import { controlsWhenShown } from '../../lib/history-rows.ts';
import { RunChanges } from './run-changes.tsx';

/** The words that take the place of Undo. */
const stateText: Readonly<Record<AppRunState, string | null>> = {
  ready: null,
  undone: 'Undone',
  changed: 'Changed later',
  nothing: null,
};

/** One note that the app changed: what happened, its lines, and Undo. */
export function RunRow({
  run,
  time,
  workspaceName,
  state,
  undoable,
  disabled,
  open,
  loading,
  onToggle,
  onUndo,
}: {
  readonly run: AppRun;
  readonly time: string;
  /** Null when the account has one workspace. */
  readonly workspaceName: string | null;
  readonly state: AppRunState;
  readonly undoable: boolean;
  readonly disabled: boolean;
  readonly open: boolean;
  /** Whether older versions of the open row are not read yet. */
  readonly loading: boolean;
  readonly onToggle: () => void;
  readonly onUndo: () => void;
}): ReactNode {
  const toggle = useRef<HTMLButtonElement | null>(null);
  const name = runName(run);
  const panelId = `app-change-${run.newest.revisionId}`;
  const facts = [runText(run), time, workspaceName];
  return (
    <>
      <ListRow density="menu" selected={open} contentEdge className="flex-wrap">
        <button
          ref={toggle}
          type="button"
          className={rowClassName({
            selected: open,
            contentEdge: true,
            inset: false,
            className: 'min-w-0 flex-1',
          })}
          aria-expanded={open}
          aria-controls={controlsWhenShown(panelId, open)}
          onClick={onToggle}
        >
          <span
            className="inline-flex shrink-0 items-center text-muted"
            aria-hidden="true"
          >
            {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col text-left">
            <span className="truncate text-body text-strong">{name}</span>
            <span className="text-secondary text-muted">
              {facts.filter(Boolean).join(' · ')}
            </span>
          </span>
        </button>
        {undoable || stateText[state] !== null ? (
          <Inset padX={2} as="span" className="shrink-0">
            {undoable ? (
              <Button
                variant="secondary"
                size="compact"
                disabled={disabled}
                label={`Undo the changes to ${name}, ${time}`}
                onClick={() => {
                  // The button goes away, so the focus stays on the row.
                  toggle.current?.focus();
                  onUndo();
                }}
              >
                Undo
              </Button>
            ) : (
              <span className="text-secondary text-muted">
                {stateText[state]}
              </span>
            )}
          </Inset>
        ) : null}
      </ListRow>
      {open ? (
        <Inset padX={2} padY={1} as="li" id={panelId}>
          <RunChanges run={run} loading={loading} key={run.oldest.revisionId} />
        </Inset>
      ) : null}
    </>
  );
}
