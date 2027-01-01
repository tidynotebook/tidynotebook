import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Form,
  Inset,
  Button,
  ColourPicker,
  Dialog,
  DialogBody,
  DialogFooter,
  FieldGroup,
  Stack,
  TextField,
  FormProblem,
  useMarkColour,
} from '@tidynotebook/ui';
import {
  createWorkspace,
  deleteWorkspace,
  leaveWorkspace,
  listWorkspaceMembers,
  updateWorkspace,
  updateWorkspaceIcon,
  type Workspace,
  type WorkspaceIcon,
} from '@tidynotebook/api-client';
import {
  customIconPart,
  workspaceMark,
  workspaceMonogram,
} from '@tidynotebook/core';
import { WorkspaceMark } from './workspace-mark.tsx';
import { formFailure, problemMessage } from '../app/problem-message.ts';
import { PlanProblem } from '../features/accounts/hosted-plan-action.tsx';
import { problemCode, problemStatus } from '../lib/problem-text.ts';
import { workspaceIconDraft } from '../lib/workspace-icon-draft.ts';
import { noteLeaving } from '../lib/workspace-recovery.ts';
const nameLimit = 200;
/** What a workspace name has to be before the dialog sends it. */
function nameProblem(name: string, taken: readonly string[]): string | null {
  if (name === '') return 'Give the workspace a name.';
  if (name.length > nameLimit)
    return `A workspace name can have up to ${String(nameLimit)} characters.`;
  if (taken.some((one) => one.toLowerCase() === name.toLowerCase()))
    return 'This workspace exists already.';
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
  const [planLimit, setPlanLimit] = useState('');

  useEffect(() => {
    if (!open) return;
    setName('');
    setError(null);
    setSaving(false);
    setPlanLimit('');
  }, [open]);

  const create = (): void => {
    if (saving) return;
    setPlanLimit('');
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
    setError(null);
    void (async (): Promise<void> => {
      const result = await createWorkspace({ body: { name: wanted } });
      setSaving(false);
      if (result.error !== undefined || result.data === undefined) {
        if (problemCode(result.error) === 'workspace_limit')
          setPlanLimit(problemMessage(result.error));
        else setError(formFailure(result.error));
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
            error={error ?? ''}
            autoComplete="off"
            onChange={(value) => {
              setName(value);
              setError(null);
            }}
          />
        </DialogBody>
        <DialogFooter problem={<PlanProblem message={planLimit} upgrade />}>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            busyText={saving && 'Making the workspace'}
          >
            Make workspace
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}

const colourId = 'edit-workspace-colour';

/**
 * The colour of the mark, with the mark beside it.
 *
 * `null` is the automatic colour, which the ID gives. The picker then stands
 * at that colour, so a change starts from what the person sees.
 */
function IconColour({
  workspace,
  color,
  onChange,
}: {
  readonly workspace: Pick<Workspace, 'workspaceId' | 'name' | 'icon'>;
  readonly color: string | null;
  readonly onChange: (color: string | null) => void;
}): ReactNode {
  const place = useRef<HTMLDivElement>(null);
  const shown = useMarkColour(workspaceMark(workspace).color, place);
  return (
    <FieldGroup
      ref={place}
      id={colourId}
      label="Icon colour"
      role="group"
      aria-labelledby={`${colourId}-label`}
      data-workspace-colour=""
    >
      <ColourPicker
        id={colourId}
        value={shown}
        preview={<WorkspaceMark size="large" workspace={workspace} />}
        onChange={onChange}
        automatic={color === null}
        onAutomatic={(automatic) => onChange(automatic ? null : shown)}
      />
    </FieldGroup>
  );
}

/** One opening of the Edit workspace dialog for one workspace. */
type EditSession = {
  /** Unique to this opening, so a result of an earlier one is ignored. */
  readonly token: symbol;
  readonly open: boolean;
  readonly workspaceId: string;
  /** The last name and mark that the server confirmed. */
  readonly stored: { readonly name: string; readonly icon?: WorkspaceIcon };
};

/** Why the mark was not saved: its letters, or the save itself. */
type MarkError = { readonly letters?: string; readonly form?: string };

/** A new colour does not make wrong letters right. */
const keepLetters = ({ letters = '' }: MarkError): MarkError => ({ letters });

/** Takes a new value and removes the failure of the last one. */
const changing =
  <T,>(change: (value: T) => void, clearFailure: () => void) =>
  (value: T): void => {
    change(value);
    clearFailure();
  };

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
  /**
   * The fields belong to the workspace that the dialog opened for. Browser
   * Back can move the shell to another workspace while the dialog is open,
   * and the dialog then starts a new session for that workspace instead of
   * applying one draft to the other. `stored` is the last name and mark the
   * server confirmed, so a retry after a partial save sends only what the
   * server does not hold yet, even before the list reloads.
   */
  const startSession = (): EditSession => ({
    token: Symbol('edit-workspace'),
    open,
    workspaceId: workspace.workspaceId,
    stored: { name: workspace.name, ...customIconPart(workspace.icon) },
  });
  const [session, setSession] = useState<EditSession>(startSession);
  const [name, setName] = useState(workspace.name);
  const [letters, setLetters] = useState(workspace.icon?.text ?? '');
  const [color, setColor] = useState<string | null>(
    workspace.icon?.color ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [markError, setMarkError] = useState<MarkError>({});
  const [saving, setSaving] = useState(false);
  const activeSession = useRef(session);
  useEffect(() => {
    activeSession.current = session;
  }, [session]);

  if (open !== session.open || workspace.workspaceId !== session.workspaceId) {
    setSession(startSession());
    setName(workspace.name);
    setLetters(workspace.icon?.text ?? '');
    setColor(workspace.icon?.color ?? null);
    setError(null);
    setMarkError({});
    setSaving(false);
  }

  const monogram = workspaceMonogram(name.trim() || session.stored.name);
  const typedLetters = letters.trim();
  const preview = {
    workspaceId: session.workspaceId,
    name: name.trim() || session.stored.name,
    icon: {
      text: typedLetters === '' ? null : typedLetters.toUpperCase(),
      color,
    },
  };

  const save = (): void => {
    if (saving) return;
    const current = session;
    const wanted = name.trim();
    const problem =
      wanted === current.stored.name
        ? null
        : nameProblem(
            wanted,
            workspaces
              .filter((one) => one.workspaceId !== current.workspaceId)
              .map((one) => one.name),
          );
    setError(problem);
    setMarkError({});
    if (problem !== null) return;
    const renames = wanted !== current.stored.name;
    const draft = workspaceIconDraft(current.stored.icon, letters, color);
    if (!renames && !draft.changed) {
      onClose();
      return;
    }
    setSaving(true);
    const live = (): boolean => activeSession.current.token === current.token;
    void (async (): Promise<void> => {
      let stored = current.stored;
      if (renames) {
        const renamed = await updateWorkspace({
          path: { workspaceId: current.workspaceId },
          body: { name: wanted },
        });
        if (!live()) return;
        if (renamed.error !== undefined) {
          setSaving(false);
          setError(formFailure(renamed.error));
          return;
        }
        stored = { ...stored, name: renamed.data.name };
        const confirmed = { ...current, stored };
        activeSession.current = confirmed;
        setSession(confirmed);
      }
      const marked = draft.changed
        ? await updateWorkspaceIcon({
            path: { workspaceId: current.workspaceId },
            body: draft.icon,
          })
        : null;
      if (!live()) return;
      setSaving(false);
      if (marked?.error !== undefined) {
        if (renames) onSaved();
        setMarkError(
          problemStatus(marked.error) === 400
            ? { letters: 'Use one or two letters or digits, or one emoji.' }
            : { form: formFailure(marked.error) },
        );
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
          <Stack gap={3}>
            <TextField
              id="edit-workspace-name"
              label="Workspace name"
              hint="The notes of the workspace do not change."
              value={name}
              error={error ?? ''}
              autoComplete="off"
              onChange={changing(setName, () => setError(null))}
            />
            <TextField
              id="edit-workspace-letters"
              label="Icon letters"
              hint={`One or two letters or digits, or one emoji. Leave it empty to use ${monogram}.`}
              placeholder={monogram}
              value={letters}
              error={markError.letters ?? ''}
              autoComplete="off"
              onChange={changing(setLetters, () => setMarkError({}))}
            />
            <IconColour
              key={session.workspaceId}
              workspace={preview}
              color={color}
              onChange={changing(setColor, () => setMarkError(keepLetters))}
            />
          </Stack>
        </DialogBody>
        <DialogFooter problem={<FormProblem message={markError.form ?? ''} />}>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" busyText={saving && 'Saving'}>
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
 * refuses the last workspace of an account whatever this screen shows.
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
        if (result.data === undefined) setError(formFailure(result.error));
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
    setError(null);
    void (async (): Promise<void> => {
      const result = await deleteWorkspace({
        path: { workspaceId: workspace.workspaceId },
      });
      setDeleting(false);
      if (result.error !== undefined) {
        setError(formFailure(result.error));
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
            error={error ?? ''}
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
            disabled={!matches}
            busyText={deleting && 'Deleting the workspace'}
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
      </DialogBody>
      <DialogFooter problem={<FormProblem message={failure ?? ''} />}>
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          busyText={busy && 'Leaving the workspace'}
          onClick={() => {
            setBusy(true);
            setFailure(null);
            const stay = noteLeaving(workspace.workspaceId);
            void leaveWorkspace({
              path: { workspaceId: workspace.workspaceId },
            })
              .then((result) => {
                if (result.data === undefined) {
                  stay();
                  setFailure(problemMessage(result.error));
                } else {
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
