/**
 * The first note of a personal workspace. A durable completion record lets
 * locked accounts wait until activation without creating the note twice.
 */
import {
  actionsForRole,
  completeWelcomeNote,
  createFileChangeset,
  generateUUID,
  workspaceText,
  requestDigest,
  verifyActor,
  type WelcomeNoteStore,
  productName,
  welcomeNotePath,
} from '@tidynotebook/core';

/** The Markdown of the welcome note. */
export const welcomeNoteText = `# Welcome to ${productName}

Select **New note** to start with a blank note. Start with a Markdown heading
to give it a name. The app saves your changes as you write.

- Type \`[[\` and select a note to link to it.
- Open **Search** and select **Insert from template** to reuse saved text.
- In **Calendar**, select **Open today's note** to write or add to today's note.
- Open **Search** (Ctrl or Cmd and P) to find words inside your notes.
`;

/**
 * Attempts the pending note. A refused write stays pending. Only a safe code
 * reaches the failure reporter, including for an unexpected exception.
 */
export async function seedWelcomeNote(
  store: WelcomeNoteStore,
  accountId: string,
  workspaceId: string,
  reportFailure: (code: string) => void,
): Promise<boolean> {
  const actor = verifyActor(
    accountId,
    [{ workspaceId, actions: actionsForRole('owner') }],
    { actsAs: 'server' },
  );
  if (!actor.ok) return false;
  const fileId = generateUUID();
  const body = {
    fileId,
    revisionId: generateUUID(),
    path: welcomeNotePath,
    text: welcomeNoteText,
    mutationId: generateUUID(),
    deviceId: generateUUID(),
    clientTime: new Date().toISOString(),
  };
  const changeset = createFileChangeset({
    workspaceId,
    fileId,
    revisionId: body.revisionId,
    path: body.path,
    content: workspaceText(body.text, 1),
    message: null,
    ids: {
      mutationId: body.mutationId,
      deviceId: body.deviceId,
      clientTime: body.clientTime,
    },
  });
  const digest = await requestDigest(
    'createFile',
    { workspaceId, fileId, ifMatch: null },
    body,
  );
  try {
    const committed = await completeWelcomeNote(
      store,
      actor.value,
      changeset,
      digest,
    );
    if (!committed.ok) reportFailure(committed.error.code);
    return committed.ok;
  } catch {
    reportFailure('unexpected');
    return false;
  }
}
