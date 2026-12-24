import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import { storableName } from '../../lib/shared-text.ts';
import { sharedItemGone } from '../../pwa/app-entries.ts';
import { removeSharedItem } from '../../pwa/shared-items.ts';
import { today } from '../daily-notes/account-day.ts';
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';
import { holdTextFor } from '../editor/held-text.ts';
import { uploadImage, type UploadedImage } from '../editor/upload-image.ts';
import { useOnline } from '../editor/use-online.ts';
import type { NewTaskWords } from '../tasks/use-add-task.ts';
import {
  createSharedNotes,
  fitsNote,
  saveProblem,
  withImages,
} from './save-shared.ts';
import type { SharedDraft } from './shared-draft.ts';

/**
 * The name and the words of a shared item, and the places it can go. The item
 * leaves the device storage only after its note or its to-do holds the words.
 */
export function useSaveShared(draft: SharedDraft, workspaceId: string) {
  const navigate = useNavigate();
  const session = useSession();
  const { store } = useLocalStore();
  const daily = useDailyNotes();
  const requestSync = useRequestSync();
  const online = useOnline();
  const [name, setName] = useState(draft.first.name);
  const [text, setText] = useState(draft.first.text);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const uploaded = useRef(new Map<File, UploadedImage>());
  const accountId = session.account?.accountId ?? null;
  const { item, images, others } = draft;
  const noteName = storableName(name);
  const waitsForNetwork = images.length > 0 && !online;
  const taken = async (): Promise<void> => {
    await removeSharedItem(window.caches, item.id);
    window.dispatchEvent(new Event(sharedItemGone));
  };

  /** The pictures in the workspace. A second try sends only what is missing. */
  async function sendImages(
    open: NonNullable<typeof store>,
  ): Promise<readonly UploadedImage[] | null> {
    for (const file of images) {
      if (uploaded.current.has(file)) continue;
      const answer = await uploadImage(open, workspaceId, file).catch(() => ({
        problem:
          'The images did not reach the server. Check the connection and try again.',
      }));
      if ('problem' in answer) {
        setProblem(answer.problem);
        return null;
      }
      uploaded.current.set(file, answer);
    }
    if (images.length > 0) requestSync();
    return images.flatMap((file) => uploaded.current.get(file) ?? []);
  }

  async function save(
    write: (
      open: NonNullable<typeof store>,
      account: string,
      sent: readonly UploadedImage[],
    ) => Promise<void>,
  ): Promise<void> {
    if (store === null || accountId === null) {
      setProblem('Local storage is unavailable, so the item was not saved.');
      return;
    }
    if (![text, ...others.map((note) => note.text)].every(fitsNote)) {
      setProblem('The text is too long for one note. Make it shorter.');
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      const sent = await sendImages(store);
      if (sent !== null) await write(store, accountId, sent);
    } catch (failure) {
      setProblem(saveProblem(failure));
    } finally {
      setBusy(false);
    }
  }

  const saveNote = () =>
    save(async (open, account, sent) => {
      const made = await createSharedNotes(
        { store: open, accountId: account, workspaceId },
        [{ name: noteName ?? draft.first.name, text }, ...others],
        sent,
      );
      await taken();
      const [fileId = ''] = made;
      const single = made.length === 1;
      if (single) holdTextFor({ fileId, text: '' });
      await navigate(`/w/${workspaceId}${single ? `/notes/${fileId}` : ''}`, {
        replace: true,
      });
    });

  const saveToday = () =>
    save((_open, _account, sent) => {
      daily.open(
        today(session.account?.preferences.tasks?.timeZone),
        (fileId, path) =>
          holdTextFor({
            fileId,
            text: withImages(text, path, sent),
            taken: () => void taken(),
          }),
      );
      return Promise.resolve();
    });

  const saveTask = () =>
    save(async () => {
      const newTask: NewTaskWords = {
        title: name.trim(),
        description: text.trim() === name.trim() ? '' : text.trim(),
      };
      await taken();
      await navigate(`/w/${workspaceId}/tasks/inbox?add=1`, {
        replace: true,
        state: { newTask },
      });
    });

  return {
    name,
    setName,
    text,
    setText,
    noteName,
    busy,
    waitsForNetwork,
    problem: problem || daily.openProblem || '',
    saveNote: () => void saveNote(),
    saveToday: () => void saveToday(),
    saveTask: () => void saveTask(),
    discard: taken,
  };
}
