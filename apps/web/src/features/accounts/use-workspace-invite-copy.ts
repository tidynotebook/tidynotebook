import { useState } from 'react';
import { readWorkspaceInviteLink } from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { copyText } from '../../platform.ts';

export const inviteLinkCopied = 'Invitation link copied.';

export type CopyProblem = {
  readonly message: string;
  readonly url?: string;
};

export function useWorkspaceInviteCopy(workspaceId: string) {
  const [problem, setProblem] = useState<CopyProblem | null>(null);

  async function copy(invitationId: string): Promise<boolean> {
    setProblem(null);
    try {
      const result = await readWorkspaceInviteLink({
        path: { workspaceId, invitationId },
      });
      if (!result.data) setProblem({ message: problemMessage(result.error) });
      else if (await copyText(result.data.url)) return true;
      else
        setProblem({
          message: 'Could not copy the link. Select and copy it yourself.',
          url: result.data.url,
        });
    } catch {
      setProblem({ message: 'The invitation link could not load.' });
    }
    return false;
  }

  return { copy, problem };
}
