/**
 * Imports notes and images from files, folders and ZIP files.
 *
 * The dialog shows what comes in and what stays out before anything is
 * written. A person can close it while the import runs: a message at the foot
 * of the window gives the end of the import.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Checkbox,
  CollapsibleSection,
  Dialog,
  DialogBody,
  DialogFooter,
  FieldGroup,
  LoadingState,
  Meter,
  Notice,
  Segment,
  SegmentedControl,
  Stack,
  TextField,
  Toast,
  WrapText,
} from '@tidynotebook/ui';
import type { LocalStore } from '@tidynotebook/sync';
import { notesAndImages } from '../../lib/import-result.ts';
import { FolderField } from '../folders/folder-tree-picker.tsx';
import { bringsFiles, droppedInput } from './dropped-input.ts';
import { newTaskId, tasksLeftLine, taskCount } from './exported-tasks.ts';
import {
  extrasLine,
  leftLines,
  planImport,
  storableFolder,
  type ImportChoices,
  type LeftFile,
} from './plan.ts';
import type { ImportInput } from './sources.ts';
import {
  useImport,
  type ImportPreview,
  type ImportState,
} from './use-import.ts';

const titleId = 'import-dialog-title';
const shownPaths = 100;

/** The files that stay out, one closed list for each reason. */
function LeftFiles({
  left,
}: {
  readonly left: readonly LeftFile[];
}): ReactNode {
  const [open, setOpen] = useState<number | null>(null);
  if (left.length === 0) return null;
  return (
    <Stack gap={1}>
      <p className="text-body text-strong">
        {left.length === 1
          ? 'This file stays out:'
          : `These ${String(left.length)} files stay out:`}
      </p>
      {leftLines(left).map(({ text, paths }, index) => (
        <CollapsibleSection
          key={text}
          id={`import-left-${String(index)}`}
          title={text}
          open={open === index}
          onToggle={(next) => setOpen(next ? index : null)}
        >
          <ul className="text-secondary text-muted">
            {paths.slice(0, shownPaths).map((path, at) => (
              <li key={`${String(at)} ${path}`}>
                <WrapText>{path}</WrapText>
              </li>
            ))}
            {paths.length > shownPaths ? (
              <li>and {String(paths.length - shownPaths)} more</li>
            ) : null}
          </ul>
        </CollapsibleSection>
      ))}
    </Stack>
  );
}

type Choices = {
  readonly target: string;
  readonly inNewFolder: boolean;
  readonly name: string;
  readonly sameName: ImportChoices['sameName'];
  readonly withTasks: boolean;
};

const noChoices: Choices = {
  target: '',
  inNewFolder: false,
  name: '',
  sameName: 'keep-both',
  withTasks: true,
};

/** The folder of the choices, or `null` while the new one has no valid name. */
function folderOf({ target, inNewFolder, name }: Choices): string | null {
  if (!inNewFolder) return target;
  const folder = storableFolder(name);
  if (folder === null) return null;
  return target === '' ? folder : `${target}/${folder}`;
}

/** Such as "2 notes and 3 tasks come in", or an empty text for nothing. */
function comesIn(notes: number, pictures: number, tasks: number): string {
  const parts = [
    ...(notes === 0 ? [] : [notesAndImages(notes, 0)]),
    ...(pictures === 0 ? [] : [notesAndImages(0, pictures)]),
    ...(tasks === 0 ? [] : [taskCount(tasks)]),
  ];
  const words = new Intl.ListFormat('en-GB').format(parts);
  return words === ''
    ? ''
    : `${words} ${notes + pictures + tasks === 1 ? 'comes' : 'come'} in.`;
}

function FolderChoice({
  choices,
  folders,
  isNamed,
  onChoose,
}: {
  readonly choices: Choices;
  readonly folders: readonly string[];
  /** Whether the new folder has a name that the workspace can keep. */
  readonly isNamed: boolean;
  readonly onChoose: (choices: Choices) => void;
}): ReactNode {
  return (
    <>
      <FolderField
        id="import-target"
        label="Import into"
        value={choices.target}
        folders={folders}
        onChange={(target) => onChoose({ ...choices, target })}
      />
      <Checkbox
        id="import-new-folder"
        label="Put everything in a new folder"
        checked={choices.inNewFolder}
        onChange={(inNewFolder) => onChoose({ ...choices, inNewFolder })}
      />
      {choices.inNewFolder ? (
        <TextField
          id="import-folder-name"
          label="Name of the new folder"
          value={choices.name}
          onChange={(name) => onChoose({ ...choices, name })}
          error={
            isNamed
              ? undefined
              : choices.name.trim() === ''
                ? 'Write a name for the new folder.'
                : 'Use a different name.'
          }
        />
      ) : null}
    </>
  );
}

function PreviewStep({
  preview,
  workspaceId,
  choices,
  folders,
  onChoose,
  onOther,
  onStart,
}: {
  readonly preview: ImportPreview;
  readonly workspaceId: string;
  readonly choices: Choices;
  readonly folders: readonly string[];
  readonly onChoose: (choices: Choices) => void;
  readonly onOther: () => void;
  readonly onStart: (choices: ImportChoices, withTasks: boolean) => void;
}): ReactNode {
  const { source, held, heldTasks, problem } = preview;
  const { sameName } = choices;
  const folder = folderOf(choices);
  const target = folder ?? choices.target;
  const { inNewFolder } = choices;
  const plan = useMemo(
    () =>
      planImport(source.files, held, {
        folder: target,
        newFolder: inNewFolder,
        sameName,
      }),
    [source, held, target, inNewFolder, sameName],
  );
  const notes = plan.files.filter((file) => file.kind === 'note').length;
  const pictures = plan.files.length - notes;
  const { tasks } = source;
  const newTasks = useMemo(
    () =>
      tasks?.open.filter((task) => !heldTasks.has(newTaskId(task, workspaceId)))
        .length ?? 0,
    [tasks, heldTasks, workspaceId],
  );
  const tasksLeft =
    tasks === undefined
      ? ''
      : tasksLeftLine(tasks, tasks.open.length - newTasks);
  const withTasks = choices.withTasks && newTasks > 0;
  const nothing = plan.files.length === 0;
  const extras = extrasLine(plan.files);
  const hasFiles = !nothing || plan.left.length > 0 || tasks === undefined;
  return (
    <>
      <DialogBody>
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
        <p className="text-body text-strong" role="status">
          {comesIn(notes, pictures, withTasks ? newTasks : 0) ||
            (tasks === undefined
              ? 'No note and no image comes in from these files.'
              : 'Nothing new comes in from these files.')}
        </p>
        {extras === '' ? null : (
          <p className="text-secondary text-muted">{extras}</p>
        )}
        {newTasks === 0 ? null : (
          <Checkbox
            id="import-tasks"
            label={`Add ${taskCount(newTasks)}`}
            checked={choices.withTasks}
            onChange={(next) => onChoose({ ...choices, withTasks: next })}
          />
        )}
        {tasksLeft === '' ? null : (
          <p className="text-secondary text-muted">{tasksLeft}</p>
        )}
        {hasFiles ? (
          <FolderChoice
            choices={choices}
            folders={folders}
            isNamed={folder !== null}
            onChoose={onChoose}
          />
        ) : null}
        {plan.sameNames === 0 ? null : (
          <FieldGroup
            id="import-same-names"
            label={
              plan.sameNames === 1
                ? '1 name is in the workspace already'
                : `${String(plan.sameNames)} names are in the workspace already`
            }
          >
            <SegmentedControl label="Files with a name in use">
              <Segment
                pressed={sameName === 'keep-both'}
                onClick={() => onChoose({ ...choices, sameName: 'keep-both' })}
              >
                Keep both
              </Segment>
              <Segment
                pressed={sameName === 'skip'}
                onClick={() => onChoose({ ...choices, sameName: 'skip' })}
              >
                Skip
              </Segment>
            </SegmentedControl>
            <p className="text-secondary text-muted">
              {sameName === 'skip'
                ? 'The files with these names stay out.'
                : 'The new files get a number in their name. Your notes do not change.'}
            </p>
          </FieldGroup>
        )}
        {plan.left.length === 0 && !nothing ? (
          <p className="text-secondary text-muted">No file stays out.</p>
        ) : (
          <LeftFiles left={plan.left} />
        )}
      </DialogBody>
      <DialogFooter preserveSecondary>
        <Button variant="secondary" onClick={onOther}>
          Choose other files
        </Button>
        <Button
          disabled={(nothing && !withTasks) || folder === null}
          onClick={() => {
            if (folder !== null)
              onStart(
                { folder, newFolder: choices.inNewFolder, sameName },
                withTasks,
              );
          }}
        >
          Import
        </Button>
      </DialogFooter>
    </>
  );
}

function RunningStep({
  state: { phase, done, total },
  onStop,
}: {
  readonly state: Extract<ImportState, { step: 'running' }>;
  readonly onStop: () => void;
}): ReactNode {
  const percent = total === 0 ? 0 : Math.floor((done / total) * 100);
  const text = {
    prepare:
      total === 0
        ? 'Reading the files'
        : `Reading the files: ${String(done)} of ${String(total)}`,
    send: `Sending the files: ${String(percent)}%`,
    store: 'The server stores the notes. This can take a few minutes.',
    tasks: `Adding the tasks: ${String(done)} of ${String(total)}`,
    stop: 'Stopping the import',
  }[phase];
  const canStop = phase !== 'store' && phase !== 'stop';
  return (
    <>
      <DialogBody>
        {canStop ? (
          <Meter
            kind="progress"
            label="Import"
            value={percent}
            max={100}
            text={text}
          />
        ) : (
          <LoadingState shape="list" rows={2} label={text} />
        )}
        <p className="text-secondary text-muted">
          You can close this window and continue to work. Keep the app open
          until the import ends.
        </p>
      </DialogBody>
      {canStop ? (
        <DialogFooter>
          <Button variant="secondary" onClick={onStop}>
            Stop the import
          </Button>
        </DialogFooter>
      ) : null}
    </>
  );
}

function ChooseStep({
  problem,
  onRead,
}: {
  readonly problem: string;
  readonly onRead: (input: ImportInput) => void;
}): ReactNode {
  const filesInput = useRef<HTMLInputElement | null>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  const chosen = (list: FileList | null): void => {
    if (list !== null && list.length > 0) onRead({ files: [...list] });
  };
  return (
    <>
      <input
        ref={filesInput}
        className="hidden"
        type="file"
        multiple
        onChange={(event) => {
          chosen(event.target.files);
          event.target.value = '';
        }}
      />
      <input
        ref={folderInput}
        className="hidden"
        type="file"
        webkitdirectory=""
        onChange={(event) => {
          chosen(event.target.files);
          event.target.value = '';
        }}
      />
      <DialogBody>
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
        <p className="text-body text-strong">
          Choose Markdown, text, Word, HTML and image files, or a ZIP file of
          them. A folder of Obsidian and the exports of Notion, Evernote, Bear
          and Google Keep work too.
        </p>
        <p className="text-secondary text-muted">
          You see what comes in before anything changes.
          <span className="coarse:hidden">
            {' '}
            You can also drop files here or on a folder of the sidebar.
          </span>
        </p>
      </DialogBody>
      <DialogFooter preserveSecondary>
        {'webkitdirectory' in HTMLInputElement.prototype ? (
          <Button
            variant="secondary"
            onClick={() => folderInput.current?.click()}
          >
            Choose a folder
          </Button>
        ) : null}
        <Button onClick={() => filesInput.current?.click()}>
          Choose files
        </Button>
      </DialogFooter>
    </>
  );
}

function FailedStep({
  state,
}: {
  readonly state: Extract<ImportState, { step: 'failed' }>;
}): ReactNode {
  return (
    <>
      <DialogBody>
        <Notice tone="problem" message={state.problem} />
      </DialogBody>
      <DialogFooter preserveSecondary>
        {state.retry === 'cancel' ? null : (
          <Button variant="secondary" onClick={state.cancel}>
            {state.retry === 'tasks'
              ? 'Leave the tasks out'
              : 'Cancel the import'}
          </Button>
        )}
        <Button onClick={state.run}>
          {
            {
              import: 'Retry the import',
              tasks: 'Try again',
              cancel: 'Retry cancellation',
            }[state.retry]
          }
        </Button>
      </DialogFooter>
    </>
  );
}

export function ImportDialog({
  open,
  onClose,
  onShow,
  store,
  accountId,
  workspaceId,
  folders,
  folder,
  input,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Opens the dialog again from the message of a hidden import. */
  readonly onShow: () => void;
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
  readonly folders: readonly string[];
  /**
   * The folder that receives the files, or an empty text for the root. Without
   * one, the choices stay as they are.
   */
  readonly folder: string | undefined;
  /** The files of a drop, which need no choice. */
  readonly input: ImportInput | undefined;
}): ReactNode {
  const { state, read, start, stop, leave } = useImport(
    store,
    accountId,
    workspaceId,
  );
  const [choices, setChoices] = useState<Choices>(noChoices);
  const [over, setOver] = useState(false);
  const content = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || folder === undefined) return;
    setChoices({ ...noChoices, target: folder });
    if (input !== undefined) read(input);
  }, [open, folder, input, read]);

  // The control with the focus goes away with its step.
  useEffect(() => {
    if (open && document.activeElement === document.body)
      content.current?.focus({ preventScroll: true });
  }, [open, state.step]);

  if (!open) {
    const message =
      state.step === 'done'
        ? state.sentence
        : 'problem' in state
          ? state.problem
          : '';
    if (message === '') return null;
    return (
      <Toast
        message={message}
        onDismiss={state.step === 'failed' ? undefined : leave}
      >
        <Button variant="secondary" size="compact" onClick={onShow}>
          Show
        </Button>
      </Toast>
    );
  }

  const close = (): void => {
    leave();
    onClose();
  };
  const choosing = state.step === 'choose' || state.step === 'preview';
  return (
    <Dialog
      open
      onClose={close}
      title={state.step === 'done' ? 'Import finished' : 'Import notes'}
      titleId={titleId}
      width="small"
    >
      <Stack
        fill
        gap={4}
        ref={content}
        tabIndex={-1}
        className={`outline-none ${over ? 'bg-hover' : ''}`}
        onDragOver={(event) => {
          if (!choosing || !bringsFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          setOver(false);
          if (!bringsFiles(event)) return;
          event.preventDefault();
          const dropped = choosing ? droppedInput(event) : null;
          if (dropped !== null) read(dropped);
        }}
      >
        {state.step === 'choose' ? (
          <ChooseStep problem={state.problem} onRead={read} />
        ) : state.step === 'reading' ? (
          <DialogBody>
            <LoadingState shape="list" rows={3} label="Reading the files" />
          </DialogBody>
        ) : state.step === 'preview' ? (
          <PreviewStep
            preview={state}
            workspaceId={workspaceId}
            choices={choices}
            folders={folders}
            onChoose={(next) =>
              setChoices(
                next.inNewFolder && !choices.inNewFolder && next.name === ''
                  ? { ...next, name: state.source.name || 'Imported notes' }
                  : next,
              )
            }
            onOther={leave}
            onStart={(next, withTasks) => start(state, next, withTasks)}
          />
        ) : state.step === 'running' ? (
          <RunningStep state={state} onStop={stop} />
        ) : state.step === 'failed' ? (
          <FailedStep state={state} />
        ) : (
          <>
            <DialogBody>
              <p className="text-body text-strong" role="status">
                {state.sentence}
              </p>
              <LeftFiles left={state.left} />
            </DialogBody>
            <DialogFooter>
              <Button onClick={close}>Done</Button>
            </DialogFooter>
          </>
        )}
      </Stack>
    </Dialog>
  );
}
