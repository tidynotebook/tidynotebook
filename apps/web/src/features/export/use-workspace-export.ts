import { useState } from 'react';
import { useSendWords } from '../../app/use-send-words.ts';
import {
  downloadAll,
  missingPicturesMessage,
  transferFailureMessage,
} from './export.ts';

type ExportStart = {
  readonly workspaceId: string;
  readonly missingPictures: number;
};

type ExportPart = {
  readonly workspaceId: string;
  readonly current: string;
  readonly next: string | null;
};

function exportHelp(isStarted: boolean, hasParts: boolean): string {
  if (hasParts) return 'If the download fails, download this part again.';
  return isStarted
    ? 'Your browser downloads the file. If the download stops, export again.'
    : 'Includes your notes, images, tasks, reminders and completion history.';
}

/** The archive of one workspace, which can have more than one part. */
export function useWorkspaceExport(workspaceId: string) {
  const sendWords = useSendWords(workspaceId);
  const [isExporting, setExporting] = useState(false);
  const [problem, setProblem] = useState('');
  const [started, setStarted] = useState<ExportStart | null>(null);
  const [part, setPart] = useState<ExportPart | null>(null);

  async function start(asked?: string): Promise<void> {
    setProblem('');
    setStarted(null);
    setExporting(true);
    try {
      const unsent = await sendWords();
      if (unsent !== null) setProblem(unsent.message);
      // Refused words need the person, and they must not hold the other notes.
      if (unsent !== null && unsent.reason !== 'refused') return;
      const { next, missingPictures } = await downloadAll(workspaceId, asked);
      setStarted({ workspaceId, missingPictures });
      if (asked !== undefined) setPart({ workspaceId, current: asked, next });
    } catch (failure: unknown) {
      setProblem(transferFailureMessage(failure));
    } finally {
      setExporting(false);
    }
  }

  const own = started?.workspaceId === workspaceId ? started : null;
  const ownPart = part?.workspaceId === workspaceId ? part : null;
  return {
    isExporting,
    help: exportHelp(own !== null, ownPart !== null),
    problems: [
      missingPicturesMessage(own?.missingPictures ?? 0),
      problem,
    ].filter((message) => message !== ''),
    part: ownPart,
    start,
  };
}
