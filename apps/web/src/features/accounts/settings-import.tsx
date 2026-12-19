import { useRef, type ReactNode } from 'react';
import { Notice } from '@tidynotebook/ui';
import { useRequestSync } from '../../app/sync.ts';
import { importResultSentence } from '../../lib/import-result.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import {
  ImportCancellationPendingError,
  importAll,
  ReplacementImportError,
  ResumableImportError,
  resumeImport,
  transferFailureMessage,
} from '../export/export.ts';
import { SettingActionRow, SettingsSection } from './settings-section.tsx';

export type SettingsImportOutcome = {
  readonly retry:
    | {
        readonly kind: 'import';
        readonly run: () => ReturnType<typeof importAll>;
      }
    | { readonly kind: 'cancel'; readonly run: () => Promise<void> }
    | null;
  readonly notice: string;
  readonly error: string;
};

export function ImportSettings({
  workspaceId,
  importing,
  outcome,
  onImport,
}: {
  readonly workspaceId: string;
  readonly importing: boolean;
  readonly outcome: SettingsImportOutcome | null;
  readonly onImport: (run: () => Promise<SettingsImportOutcome>) => void;
}): ReactNode {
  const {
    retry = null,
    notice: importNotice = '',
    error: importError = '',
  } = outcome ?? {};
  const importInput = useRef<HTMLInputElement | null>(null);
  const requestSync = useRequestSync();
  function runImport(
    run: () => Promise<Awaited<ReturnType<typeof importAll>> | void>,
    previousRetry: SettingsImportOutcome['retry'] = null,
  ): void {
    onImport(async () => {
      try {
        const result = await run();
        if (result !== undefined) requestSync();
        return {
          retry: null,
          notice:
            result === undefined
              ? 'The ZIP upload was cancelled.'
              : importResultSentence(result),
          error: '',
        };
      } catch (failure) {
        return {
          retry:
            failure instanceof ImportCancellationPendingError
              ? { kind: 'cancel', run: failure.retryCancellation }
              : failure instanceof ResumableImportError
                ? {
                    kind: 'import',
                    run:
                      failure.retry ??
                      (() => resumeImport(workspaceId, failure.importId)),
                  }
                : failure instanceof ReplacementImportError
                  ? previousRetry
                  : null,
          notice: '',
          error: transferFailureMessage(failure),
        };
      }
    });
  }

  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'import')}
      grouped
      rows
      description="A zip of Markdown files and images. Paths and links are kept."
    >
      <input
        ref={importInput}
        className="sr-only"
        type="file"
        accept=".zip,application/zip"
        aria-label="Choose a workspace zip archive"
        disabled={importing}
        onChange={(event): void => {
          const file = event.target.files?.[0];
          if (file === undefined) return;
          event.target.value = '';
          runImport(() => importAll(workspaceId, file), retry);
        }}
      />
      {retry ? (
        <SettingActionRow
          label="Replace the current upload"
          actionLabel="Choose a different ZIP"
          disabled={importing}
          onClick={() => importInput.current?.click()}
        />
      ) : null}
      <SettingActionRow
        label={
          retry?.kind === 'cancel' ? 'Cancel ZIP upload' : 'Import workspace…'
        }
        actionLabel={
          retry?.kind === 'cancel'
            ? 'Retry cancellation'
            : retry
              ? 'Retry import'
              : 'Import'
        }
        help={
          retry?.kind === 'cancel'
            ? 'Remove the saved parts of the refused upload.'
            : retry
              ? 'Continue the current upload.'
              : 'A zip of Markdown files and images. Paths and links are kept.'
        }
        disabled={importing}
        onClick={() => {
          if (retry) runImport(retry.run);
          else importInput.current?.click();
        }}
      />
      {importNotice === '' ? null : (
        <Notice tone="info" message={importNotice} />
      )}
      {importError === '' ? null : (
        <Notice tone="problem" message={importError} />
      )}
    </SettingsSection>
  );
}
