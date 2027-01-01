import { useCallback } from 'react';
import type { UnsentWords } from '../lib/send-words.ts';
import { useSession } from './session.ts';
import { useLocalStore } from './store.ts';

/** `sendWords` for the notes of one workspace on this device. */
export function useSendWords(
  workspaceId: string,
): (fileIds?: readonly string[]) => Promise<UnsentWords | null> {
  const { store } = useLocalStore();
  const accountId = useSession().account?.accountId ?? null;
  return useCallback(
    async (fileIds) => {
      if (store === null || accountId === null) return null;
      const { sendWords } = await import('../lib/send-words.ts');
      return sendWords(store, { accountId, workspaceId }, fileIds);
    },
    [store, accountId, workspaceId],
  );
}
