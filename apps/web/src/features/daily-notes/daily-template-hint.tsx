import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import {
  dailyTemplateHint,
  wantsDailyTemplate,
} from '../../lib/daily-template-hint.ts';
import { closeHint } from '../../lib/hint-memory.ts';
import { useFiles } from '../../shell/files-context.ts';
import { SetupHint } from '../setup-hints/setup-hint.tsx';
import { useDailyNotes } from './daily-notes-context.ts';

/**
 * Names the template of the daily notes one time. The answer is fixed when
 * the calendar opens, so no hint comes in while a person writes.
 */
export function DailyTemplateHint({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const role = useWorkspaceRole(workspaceId);
  const { notes, loading } = useFiles();
  const state = useDailyNotes().settings;
  const settings = state.status === 'ready' ? state.settings : null;
  const [wanted, setWanted] = useState<boolean | null>(null);
  if (wanted === null && settings !== null && !loading)
    setWanted(wantsDailyTemplate(notes, settings));
  const chosen = settings !== null && settings.templateFileId !== null;
  useEffect(() => {
    if (chosen) closeHint(dailyTemplateHint, accountId);
  }, [chosen, accountId]);
  const mayWrite = role !== undefined && role !== 'viewer';
  return wanted === true && !chosen && mayWrite ? (
    <SetupHint
      id={dailyTemplateHint}
      message="Start each daily note from a template."
      settings={{ page: 'daily-notes', label: 'Choose a template' }}
      once
    />
  ) : null;
}
