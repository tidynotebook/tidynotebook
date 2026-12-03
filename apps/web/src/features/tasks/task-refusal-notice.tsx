import { Notice } from '@notesapp/ui';
import { AttentionLink } from '../attention/attention-link.tsx';

export function TaskRefusalNotice({
  workspaceId,
  count,
  workspaceName,
}: {
  workspaceId: string;
  count: number;
  workspaceName?: string | undefined;
}) {
  if (count === 0) return null;
  return (
    <Notice
      tone="problem"
      message={
        workspaceName
          ? 'A task change could not be saved in ' + workspaceName + '.'
          : 'A task change could not be saved.'
      }
    >
      <AttentionLink workspaceId={workspaceId} count={count} />
    </Notice>
  );
}
