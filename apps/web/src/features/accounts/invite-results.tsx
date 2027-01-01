import type { WorkspaceInviteResult } from '@tidynotebook/api-client';
import {
  AlertCircleIcon,
  Card,
  CheckIcon,
  IconSlot,
  InfoIcon,
  ListRow,
} from '@tidynotebook/ui';
import type { ReactNode } from 'react';
import { useWorkspaceInviteCopy } from './use-workspace-invite-copy.ts';
import {
  CopyInviteButton,
  InviteCopyProblem,
} from './workspace-invite-copy.tsx';

function InviteResultRow({
  workspaceId,
  result: { invitationId, ...result },
}: {
  readonly workspaceId: string;
  readonly result: WorkspaceInviteResult;
}): ReactNode {
  const { copy, problem } = useWorkspaceInviteCopy(workspaceId);
  return (
    <ListRow
      label={result.email}
      leading={
        <IconSlot
          className={
            result.outcome === 'created' ? 'text-success' : 'text-muted'
          }
        >
          {result.outcome === 'created' ? (
            <CheckIcon />
          ) : result.outcome === 'pending_limit' ? (
            <AlertCircleIcon />
          ) : (
            <InfoIcon />
          )}
        </IconSlot>
      }
      help={
        result.outcome === 'pending_invite'
          ? 'Already invited. Copy the link to send it again.'
          : result.outcome === 'already_member'
            ? 'Already a member.'
            : result.outcome === 'pending_limit'
              ? 'This workspace has too many pending invitations.'
              : result.delivery === 'sent'
                ? 'Email sent.'
                : 'Invitation created. Copy the link to send it.'
      }
      details={
        problem === null ? undefined : <InviteCopyProblem problem={problem} />
      }
      control={
        invitationId === undefined ? undefined : (
          <CopyInviteButton copy={() => copy(invitationId)} />
        )
      }
    />
  );
}

/** What happened with each address of one invitation. */
export function InviteResults({
  workspaceId,
  results,
}: {
  readonly workspaceId: string;
  readonly results: readonly WorkspaceInviteResult[];
}): ReactNode {
  return (
    <Card responsive>
      {results.map((result, index) => (
        <InviteResultRow
          key={`${result.email}:${index}`}
          workspaceId={workspaceId}
          result={result}
        />
      ))}
    </Card>
  );
}
