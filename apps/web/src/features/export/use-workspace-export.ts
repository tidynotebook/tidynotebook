import { useState } from 'react';
import { useSendWords } from '../../app/use-send-words.ts';
import { downloadAll, transferFailureMessage } from './export.ts';

type ExportPart = {
  readonly workspaceId: string;
  readonly current: string;
  readonly next: string | null;
};

/** The archive of one workspace, which can have more than one part. */
export function useWorkspaceExport(workspaceId: string) {
  const sendWords = useSendWords(workspaceId);
  const [isExporting, setExporting] = useState(false);
  const [problem, setProblem] = useState('');
  const [part, setPart] = useState<ExportPart | null>(null);

  async function start(asked?: string): Promise<void> {
    setProblem('');
    setExporting(true);
    try {
      const unsent = await sendWords();
      if (unsent !== null) setProblem(unsent.message);
      // Refused words need the person, and they must not hold the other notes.
      if (unsent !== null && unsent.reason !== 'refused') return;
      const next = await downloadAll(workspaceId, asked);
      if (asked !== undefined) setPart({ workspaceId, current: asked, next });
    } catch (failure: unknown) {
      setProblem(transferFailureMessage(failure));
    } finally {
      setExporting(false);
    }
  }

  return {
    isExporting,
    problem,
    part: part?.workspaceId === workspaceId ? part : null,
    start,
  };
}
