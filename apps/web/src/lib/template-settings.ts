import {
  templateFolderProblem,
  type TemplateFolderProblem,
  type TemplateSettings,
} from '@tidynotebook/core';
import { cachedObject } from './member-settings.ts';

/** The name of the template settings in their browser settings key. */
export const templateSettingsName = 'templates';

/** The text that this device keeps for one answer of the server. */
export function formatCachedTemplateSettings(
  settings: TemplateSettings,
): string {
  return JSON.stringify({ folder: settings.folder });
}

/** The settings of a cached copy, or `null` when the copy does not parse. */
export function parseCachedTemplateSettings(
  source: string | null,
): TemplateSettings | null {
  const row = cachedObject(source);
  if (row === null) return null;
  const folder = row['folder'];
  // A folder that the server would not store is no copy of an answer.
  if (typeof folder !== 'string' || templateFolderProblem(folder) !== null)
    return null;
  return { folder };
}

/** What a person reads when a typed folder cannot hold the templates. */
export const templateFolderSentences: Readonly<
  Record<TemplateFolderProblem, string>
> = {
  empty: 'Type the name of a folder.',
  folder: 'That folder name cannot be stored. Change the name and try again.',
};

/**
 * What a person reads when the server refused a change of the folder.
 *
 * The server answers `invalid_path` for a folder that it cannot store, which
 * has its own sentence. Every other refusal takes the one sentence of the
 * problem that the caller already chose.
 */
export function templateSettingsProblem(
  status: number,
  general: string,
): string {
  return status === 422 ? templateFolderSentences.folder : general;
}
