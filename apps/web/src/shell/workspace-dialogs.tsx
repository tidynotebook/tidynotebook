import { useEffect, useState, type ReactNode } from 'react';
import {
  Form,
  Inset,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  fieldLabelClassName,
  Inline,
  Notice,
  Stack,
  TextField,
} from '@notesapp/ui';
import {
  createWorkspace,
  deleteWorkspace,
  leaveWorkspace,
  listWorkspaceMembers,
  updateWorkspace,
  updateWorkspaceIcon,
  type Workspace,
  type WorkspaceIconColor,
} from '@notesapp/api-client';
import {
  normalizeWorkspaceIconText,
  workspaceIconColors,
  workspaceMonogram,
} from '@notesapp/core';
import { WorkspaceMark } from './workspace-mark.tsx';
import { problemMessage } from '../app.tsx';
import { HostedPlanUpgrade } from '../features/accounts/hosted-plan-action.tsx';
import { problemCode } from '../lib/problem-text.ts';
const nameLimit = 200;
/** What a workspace name has to be before the dialog sends it. */
function nameProblem(name: string, taken: readonly string[]): string | null {
  if (name === '') return 'Give the workspace a name.';
  if (name.length > nameLimit)
    return `A workspace name can have up to ${String(nameLimit)} characters.`;
  if (taken.some((one) => one.toLowerCase() === name.toLowerCase()))
    return `A workspace named ${name} already exists.`;
  return null;
}

/**
 * Makes a workspace and opens it.
 *
 * The new workspace starts empty, so the person lands on the empty state of
 * the note list and the one action that fills it.
 */
export function NewWorkspaceDialog({
  open,
  onClose,
  workspaces,
  onCreated,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly workspaces: readonly Workspace[];
  readonly onCreated: (workspace: Workspace) => void;
}): ReactNode {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [planLimit, setPlanLimit] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setError(null);
    setSaving(false);
    setPlanLimit(false);
  }, [open]);

  const create = (): void => {
    if (saving) return;
    setPlanLimit(false);
    const wanted = name.trim();
    const problem = nameProblem(
      wanted,
      workspaces.map((workspace) => workspace.name),
    );
    if (problem !== null) {
      setError(problem);
      return;
    }
    setSaving(true);
    void (async (): Promise<void> => {
      const result = await createWorkspace({ body: { name: wanted } });
      setSaving(false);
      if (result.error !== undefined || result.data === undefined) {
        setPlanLimit(problemCode(result.error) === 'workspace_limit');
        setError(problemMessage(result.error));
        return;
      }
      onCreated(result.data);
      onClose();
    })();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New workspace"
      titleId="new-workspace-title"
      width="small"
    >
      <Form
        regions
        onSubmit={(event): void => {
          event.preventDefault();
          create();
        }}
      >
        <DialogBody>
          <TextField
            id="new-workspace-name"
            label="Workspace name"
            hint="The workspace starts empty and keeps its notes apart from every other workspace."
            value={name}
            error={error ?? undefined}
            autoComplete="off"
            onChange={(value) => {
              setName(value);
              setError(null);
            }}
          />
          {planLimit && error !== null ? <HostedPlanUpgrade /> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            Make workspace
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}

/** The colour choices of the mark. `null` is the colour the ID gives. */
const markColors: readonly (WorkspaceIconColor | null)[] = [
  null,
  ...workspaceIconColors,
];

function colorLabel(color: WorkspaceIconColor | null): string {
  return color === null
    ? 'Automatic'
    : color.charAt(0).toUpperCase() + color.slice(1);
}

/**
 * Renames the open workspace and sets its mark.
 *
 * The mark is one or two letters on a colour. Empty letters and the
 * Automatic colour keep the default, so a rename still changes the monogram
 * of a workspace that has no custom letters.
 */
export function EditWorkspaceDialog({
  open,
  onClose,
  workspace,
  workspaces,
  onSaved,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly workspace: Workspace;
  readonly workspaces: readonly Workspace[];
  readonly onSaved: () => void;
}): ReactNode {
  const [name, setName] = useState(workspace.name);
  const [letters, setLetters] = useState(workspace.icon?.text ?? '');
  const [color, setColor] = useState<WorkspaceIconColor | null>(
    workspace.icon?.color ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [lettersError, setLettersError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The fields reset when the dialog opens and not when the workspace
  // changes. A rename that succeeds before the mark fails reloads the list,
  // and the person keeps the mark they chose and its error for a retry.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(workspace.name);
      setLetters(workspace.icon?.text ?? '');
      setColor(workspace.icon?.color ?? null);
      setError(null);
      setLettersError(null);
      setSaving(false);
    }
  }

  const monogram = workspaceMonogram(name.trim() || workspace.name);
  const preview = {
    workspaceId: workspace.workspaceId,
    name: name.trim() || workspace.name,
    icon: { text: normalizeWorkspaceIconText(letters), color },
  };

  const save = (): void => {
    if (saving) return;
    const wanted = name.trim();
    const problem =
      wanted === workspace.name
        ? null
        : nameProblem(
            wanted,
            workspaces
              .filter((one) => one.workspaceId !== workspace.workspaceId)
              .map((one) => one.name),
          );
    const text =
      letters.trim() === '' ? null : normalizeWorkspaceIconText(letters);
    const lettersProblem =
      letters.trim() !== '' && text === null
        ? 'Use one or two letters or digits, or one emoji.'
        : null;
    setError(problem);
    setLettersError(lettersProblem);
    if (problem !== null || lettersProblem !== null) return;
    const renames = wanted !== workspace.name;
    const marks =
      text !== (workspace.icon?.text ?? null) ||
      color !== (workspace.icon?.color ?? null);
    if (!renames && !marks) {
      onClose();
      return;
    }
    setSaving(true);
    void (async (): Promise<void> => {
      const renamed = renames
        ? await updateWorkspace({
            path: { workspaceId: workspace.workspaceId },
            body: { name: wanted },
          })
        : null;
      if (renamed?.error !== undefined) {
        setSaving(false);
        setError(problemMessage(renamed.error));
        return;
      }
      const marked = marks
        ? await updateWorkspaceIcon({
            path: { workspaceId: workspace.workspaceId },
            body: { text, color },
          })
        : null;
      setSaving(false);
      if (marked?.error !== undefined) {
        if (renames) onSaved();
        setLettersError(problemMessage(marked.error));
        return;
      }
      onSaved();
      onClose();
    })();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Edit workspace"
      titleId="edit-workspace-title"
      width="small"
    >
      <Form
        regions
        onSubmit={(event): void => {
          event.preventDefault();
          save();
        }}
      >
        <DialogBody>
          <Stack gap={4}>
            <TextField
              id="edit-workspace-name"
              label="Workspace name"
              hint="The notes of the workspace do not change."
              value={name}
              error={error ?? undefined}
              autoComplete="off"
              onChange={(value) => {
                setName(value);
                setError(null);
              }}
            />
            <TextField
              id="edit-workspace-letters"
              label="Icon letters"
              hint={`One or two letters or digits, or one emoji. Leave it empty to use ${monogram}.`}
              placeholder={monogram}
              value={letters}
              error={lettersError ?? undefined}
              autoComplete="off"
              onChange={(value) => {
                setLetters(value);
                setLettersError(null);
              }}
            />
            <Stack gap={1} pad={0} as="fieldset" className="min-w-0 border-0">
              <legend className={fieldLabelClassName}>Icon colour</legend>
              <Inline gap={2} padY={2} wrap data-workspace-colors="">
                {markColors.map((choice) => {
                  const chosen = choice === color;
                  return (
                    <label
                      key={choice ?? 'automatic'}
                      data-tooltip={colorLabel(choice)}
                      className={`inline-flex cursor-pointer rounded-md ring-offset-2 ring-offset-card has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-focus ${chosen ? 'ring-2 ring-strong' : ''}`}
                    >
                      <input
                        className="sr-only"
                        type="radio"
                        name="workspace-icon-color"
                        value={choice ?? 'automatic'}
                        aria-label={colorLabel(choice)}
                        checked={chosen}
                        onChange={() => setColor(choice)}
                      />
                      <WorkspaceMark
                        size="large"
                        workspace={{
                          ...preview,
                          icon: { text: preview.icon.text, color: choice },
                        }}
                      />
                    </label>
                  );
                })}
              </Inline>
            </Stack>
          </Stack>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={saving}>
            Save
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}

/**
 * Deletes the open workspace and everything in it.
 *
 * The step is not reversible and there is no Trash above a workspace, so the
 * dialog states what goes and asks the person to confirm the name. The server
 * refuses the last workspace of an account whatever this screen shows
 * (record 0051).
 */
export function DeleteWorkspaceDialog({
  open,
  onClose,
  workspace,
  onDeleted,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly workspace: Workspace;
  readonly onDeleted: () => void;
}): ReactNode {
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [otherMembers, setOtherMembers] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setOtherMembers(null);
    void listWorkspaceMembers({ path: { workspaceId: workspace.workspaceId } })
      .then((result) => {
        if (!active) return;
        if (result.data === undefined) setError(problemMessage(result.error));
        else setOtherMembers(result.data.memberCount - 1);
      })
      .catch(() => {
        if (active) setError('The member count could not load.');
      });
    return () => {
      active = false;
    };
  }, [open, workspace.workspaceId]);

  useEffect(() => {
    if (!open) return;
    setConfirmation('');
    setError(null);
    setDeleting(false);
  }, [open]);

  const matches =
    otherMembers !== null && confirmation.trim() === workspace.name;

  const remove = (): void => {
    if (deleting || !matches) return;
    setDeleting(true);
    void (async (): Promise<void> => {
      const result = await deleteWorkspace({
        path: { workspaceId: workspace.workspaceId },
      });
      setDeleting(false);
      if (result.error !== undefined) {
        setError(problemMessage(result.error));
        return;
      }
      onDeleted();
      onClose();
    })();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Delete workspace permanently"
      titleId="delete-workspace-title"
      width="small"
    >
      <Form
        regions
        onSubmit={(event): void => {
          event.preventDefault();
          remove();
        }}
      >
        <DialogBody>
          <Inset as="p" className="text-body text-strong">
            Every note, version and published link of {workspace.name} goes. You
            cannot get them back.
            {otherMembers === null || otherMembers === 0
              ? ''
              : otherMembers === 1
                ? ' One other member will lose access.'
                : ` ${otherMembers} other members will lose access.`}
          </Inset>
          <TextField
            id="delete-workspace-name"
            label={`Type ${workspace.name} to confirm`}
            value={confirmation}
            error={error ?? undefined}
            autoComplete="off"
            onChange={(value) => {
              setConfirmation(value);
              setError(null);
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            type="submit"
            disabled={deleting || !matches}
          >
            Delete permanently
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}

export function LeaveWorkspaceDialog({
  open,
  workspace,
  onClose,
  onLeft,
}: {
  readonly open: boolean;
  readonly workspace: Workspace;
  readonly onClose: () => void;
  readonly onLeft: () => void;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Leave workspace"
      titleId="leave-workspace-title"
      width="small"
    >
      <DialogBody>
        <p className="text-body text-strong">
          You will lose access to {workspace.name}.
        </p>
        {failure === null ? null : <Notice tone="problem" message={failure} />}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setFailure(null);
            void leaveWorkspace({
              path: { workspaceId: workspace.workspaceId },
            })
              .then((result) => {
                if (result.data === undefined)
                  setFailure(problemMessage(result.error));
                else {
                  onClose();
                  onLeft();
                }
              })
              .finally(() => setBusy(false));
          }}
        >
          Leave workspace
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
