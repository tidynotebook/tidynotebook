import { memberSettingsKey } from '../lib/member-settings.ts';

export const noteMovesKey = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('note-moves', accountId, workspaceId);
