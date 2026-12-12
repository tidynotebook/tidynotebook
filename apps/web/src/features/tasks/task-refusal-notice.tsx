import { Notice } from '@tidynotebook/ui';
import { AttentionLink } from '../attention/attention-link.tsx';

export default function TaskRefusalNotice({
  workspaceId,
  count,
  workspaceName,
}: {
  workspaceId: string;
  count: number;
  workspaceName?: string | undefined;
}) {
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
