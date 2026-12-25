import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { LocalStore } from '@tidynotebook/sync';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import { storableName } from '../../lib/shared-text.ts';
import { sharedItemsChanged } from '../../pwa/app-entries.ts';
import { finishSharedItem } from '../../pwa/shared-item-saved.ts';
import { savingSharedItem, updateSharedItem } from '../../pwa/shared-items.ts';
import { today } from '../daily-notes/account-day.ts';
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';
import { dropHeldText, holdTextFor } from '../editor/held-text.ts';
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

/** How long after a key the typed words go to the storage of the item. */
const keepEditMs = 400;

/** Keeps the typed words with the item, so a reload does not lose them. */
function useKeptEdit(
  { item, first }: SharedDraft,
  name: string,
  text: string,
): void {
  const { id, saved } = item;
  const kept = useRef(first);
  useEffect(() => {
    if (kept.current.name === name && kept.current.text === text) return;
    const keep = (): void => {
      if (kept.current.name === name && kept.current.text === text) return;
      kept.current = { name, text };
      const edit = { saved, name, text };
      updateSharedItem(window.caches, id, { edit }).catch(() => {
        // The page still shows the words.
      });
    };
    const onHidden = (): void => {
      if (document.visibilityState === 'hidden') keep();
    };
    const timer = window.setTimeout(keep, keepEditMs);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [id, saved, name, text]);
}

/** What the page says while the images of an item go up. */
function sendingLine(sent: number, all: number): string {
  if (all === 1) return 'Saving the image.';
  return `Saving image ${String(Math.min(sent + 1, all))} of ${String(all)}.`;
}

/** Sends the images that `sent` lacks. Answers why one did not go, or `null`. */
async function sendImages(
  store: LocalStore,
  place: { readonly accountId: string; readonly workspaceId: string },
  images: readonly File[],
  sent: Map<File, UploadedImage>,
  say: (line: string) => void,
): Promise<string | null> {
  for (const file of images) {
    if (sent.has(file)) continue;
    say(sendingLine(sent.size, images.length));
    const answer = await uploadImage(store, place, file).catch(() => ({
      problem:
        'The images did not reach the server. Check the connection and try again.',
    }));
    if ('problem' in answer) return answer.problem;
    sent.set(file, answer);
  }
  return null;
}

function taskWords(
  name: string,
  text: string,
  sharedItem: string,
): NewTaskWords {
  const title = name.trim();
  const description = text.trim();
  return {
    title,
    description: description === title ? '' : description,
    sharedItem,
  };
}

/**
 * The name and the words of a shared item, and the places it can go. The item
 * leaves the device storage only after this device stored its note or its to-do.
 */
export function useSaveShared(
  draft: SharedDraft,
  workspaceId: string,
  heard: {
    /** The item is in no storage now. */
    readonly gone: () => void;
    /** The person does not want the item. */
    readonly discarded: () => void;
    /** A save stopped after this many notes of the item. */
    readonly stopped: (saved: number, problem: string) => void;
  },
) {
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
  useKeptEdit(draft, name, text);
  const [sending, setSending] = useState('');
  const discarded = useRef(false);
  const uploaded = useRef(new Map<File, UploadedImage>());
  const accountId = session.account?.accountId ?? null;
  const { item, images, others } = draft;
  const noteName = storableName(name);
  const waitsForNetwork = images.length > 0 && !online;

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
    if (!fitsNote(text)) {
      setProblem('The text is too long for one note. Make it shorter.');
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      const answer = await savingSharedItem(
        window.caches,
        item.id,
        async () => {
          const sent = uploaded.current;
          const at = { accountId, workspaceId };
          const refusal = await sendImages(
            store,
            at,
            images,
            sent,
            setSending,
          );
          if (images.length > 0) requestSync();
          if (refusal !== null) setProblem(refusal);
          else if (!discarded.current)
            await write(
              store,
              accountId,
              images.flatMap((file) => sent.get(file) ?? []),
            );
        },
      );
      if (answer === 'busy')
        setProblem('Another window of this app saves this item now.');
      if (answer === 'gone') heard.gone();
    } catch (failure) {
      setProblem(saveProblem(failure));
    } finally {
      setBusy(false);
      setSending('');
    }
  }

  const saveNote = () =>
    save(async (open, account, sent) => {
      const notes = [{ name: noteName ?? draft.first.name, text }, ...others];
      let saved = 0;
      const made = await createSharedNotes(
        { store: open, accountId: account, workspaceId },
        notes,
        sent,
        async (count) => {
          saved = count;
          if (count === notes.length) return;
          // A full device can refuse this. The page then still knows it.
          await updateSharedItem(window.caches, item.id, {
            saved: item.saved + count,
          }).catch(() => {});
        },
      ).catch((failure: unknown) => {
        if (saved === 0) throw failure;
        heard.stopped(item.saved + saved, saveProblem(failure, saved));
        return null;
      });
      if (made === null) return;
      await finishSharedItem(item.id);
      const [fileId = ''] = made;
      const single = made.length === 1;
      if (single) void holdTextFor(fileId, '');
      await navigate(`/w/${workspaceId}${single ? `/notes/${fileId}` : ''}`, {
        replace: true,
      });
    });

  const saveToday = () =>
    save(async (_open, _account, sent) => {
      let stored = Promise.resolve(false);
      const opened = await daily.open(
        today(session.account?.preferences.tasks?.timeZone),
        (fileId, path) => {
          if (!discarded.current)
            stored = holdTextFor(fileId, withImages(text, path, sent));
        },
      );
      if (!opened) dropHeldText();
      if (await stored) await finishSharedItem(item.id);
      else window.dispatchEvent(new Event(sharedItemsChanged));
    });

  const saveTask = () =>
    save(async () => {
      const newTask = taskWords(name, text, item.id);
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
    /** The line about the images on their way, or an empty one. */
    sending,
    waitsForNetwork,
    problem: problem || daily.openProblem || '',
    saveNote: () => void saveNote(),
    saveToday: () => void saveToday(),
    saveTask: () => void saveTask(),
    /** Works during a save too, which then writes nothing more. */
    discard: () => {
      discarded.current = true;
      daily.cancel();
      void finishSharedItem(item.id).then(heard.discarded);
    },
  };
}
