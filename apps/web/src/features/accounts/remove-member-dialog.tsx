import { useState, type ReactNode } from 'react';
import {
  removeWorkspaceMember,
  type WorkspaceMember,
} from '@tidynotebook/api-client';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Form,
  FormProblem,
  Inset,
} from '@tidynotebook/ui';
import { problemMessage } from '../../app/problem-message.ts';

/** The question before a person loses the access to a workspace. */
export function RemoveMemberDialog({
  workspaceId,
  workspaceName,
  member,
  freesSeat,
  onClose,
  onRemoved,
}: {
  readonly workspaceId: string;
  readonly workspaceName: string;
  readonly member: WorkspaceMember;
  readonly freesSeat: boolean;
  readonly onClose: () => void;
  readonly onRemoved: () => void;
}): ReactNode {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const name = member.displayName ?? member.email;
  return (
    <Dialog
      open
      titleId="remove-workspace-member-title"
      title="Remove from workspace"
      titleDivider={false}
      describedBy="remove-workspace-member-detail"
      width="small"
      onClose={onClose}
    >
      <Form
        regions
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setProblem('');
          void removeWorkspaceMember({
            path: { workspaceId, accountId: member.accountId },
          })
            .then((result) => {
              if (result.data === undefined)
                setProblem(problemMessage(result.error));
              else onRemoved();
            })
            .finally(() => setBusy(false));
        }}
      >
        <DialogBody>
          <Inset
            as="p"
            id="remove-workspace-member-detail"
            className="text-body text-strong"
          >
            {name} will lose access to {workspaceName}.
          </Inset>
          {freesSeat ? <Inset as="p">{name}'s seat becomes free.</Inset> : null}
        </DialogBody>
        <DialogFooter problem={<FormProblem message={problem} />}>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" type="submit" busyText={busy && 'Removing'}>
            Remove
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}
