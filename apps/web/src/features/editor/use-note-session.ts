import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import { createFactStore } from '../../lib/fact-store.ts';
import { registerOpenNote } from '../../lib/save-open-notes.ts';
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';
import { useActiveNoteControl } from './active-note-context.ts';
import type { NoteAcceptanceState } from './device-note.ts';
import type { NoteAcceptance } from './live-note-join.ts';
import {
  useNoteSavePublisher,
  useRegisterNoteDraftFlush,
} from './note-save-hooks.ts';
import {
  createNoteSession,
  type NoteSession,
  type NoteSessionInput,
  type NoteSessionOptions,
} from './note-session.ts';
import { useScreenNote, type ScreenNote } from './screen-note.ts';
import { useUnsafeReloadGuard } from './use-unsafe-reload-guard.ts';

/** Safety refresh when browser invalidation messages are unavailable. */
const saveStateFallbackMs = 30_000;

/** The session of the mounted editor and what the screen shares with it. */
export type OpenNoteSession = {
  readonly session: NoteSession;
  readonly screen: ScreenNote;
  readonly accepted: NoteAcceptance;
  /** Whether the server has a version of the note, also one in Trash. */
  readonly onServer: () => boolean;
  /** The root of the note, which states the save state for automation. */
  readonly rootRef: RefObject<HTMLDivElement | null>;
};

/** Builds the session of the mounted editor once and gives it each render. */
export function useNoteSession(
  input: Omit<NoteSessionInput, 'dailyLayout' | 'announceText'>,
  opened: NoteSessionOptions<number>['opened'] & {
    readonly acceptance: NoteAcceptanceState;
  },
): OpenNoteSession {
  const daily = useDailyNotes().settings;
  const { announce } = useActiveNoteControl();
  const current: NoteSessionInput = {
    ...input,
    dailyLayout: daily.status === 'ready' ? daily.settings : null,
    announceText: announce,
  };
  const latest = useRef(current);
  latest.current = current;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const screen = useScreenNote(opened.document, opened.text);
  const publish = useNoteSavePublisher();
  const leavePage = useRef((): void => {});
  const guardReload = useUnsafeReloadGuard(leavePage);
  const [accepted] = useState(() =>
    createFactStore(opened.acceptance === 'accepted', Object.is),
  );
  const [session] = useState(() =>
    createNoteSession({
      latest: () => latest.current,
      opened,
      screen,
      accepted,
      show: {
        showState: (state) => {
          const root = rootRef.current;
          if (root !== null && root.dataset['saveState'] !== state)
            root.dataset['saveState'] = state;
        },
        publish,
        guardReload,
      },
      timers: {
        now: () => performance.now(),
        defer: (run, delayMs) => window.setTimeout(run, delayMs),
        cancel: (token: number) => window.clearTimeout(token),
      },
      frame: (run) => {
        const token = window.requestAnimationFrame(run);
        return () => {
          window.cancelAnimationFrame(token);
        };
      },
    }),
  );
  leavePage.current = () => {
    session.leavePage(true);
  };
  useLayoutEffect(() => session.facts.mount(), [session]);
  const onServer = (): boolean =>
    opened.acceptance !== 'unsent' || accepted.get();
  return { session, screen, accepted, onServer, rootRef };
}

/** Whether the server still has the open note in Trash. */
export const useRestoring = (
  opened: NoteAcceptanceState | undefined,
  accepted: NoteAcceptance,
): boolean =>
  useSyncExternalStore(
    accepted.subscribe,
    () => opened === 'restoring' && !accepted.get(),
  );

/**
 * Connects the session to the store, the window and the page while the note is
 * open. It runs after the hook that makes the view, so the last save of a
 * closed note follows the end of its view.
 */
export function useNoteSaving(
  session: NoteSession,
  workingCopyId: string,
  readOnly: boolean,
): void {
  useRegisterNoteDraftFlush({
    flushDraft: session.keepWork,
    flushDraftForHandoff: session.keepDraftForHandoff,
  });

  useEffect(() => {
    const stopReads = session.reads.mount();
    const polling = window.setInterval(session.reads.poll, saveStateFallbackMs);
    return () => {
      window.clearInterval(polling);
      stopReads();
      session.stopWaiting();
    };
  }, [session, workingCopyId]);

  useEffect(() => session.open(), [session, workingCopyId]);

  useEffect(() => {
    if (!readOnly) session.versions.resume();
  }, [session, readOnly]);

  useEffect(() => registerOpenNote(session), [session]);

  // The window shortcut also saves when the note name field has focus.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (!event.metaKey && !event.ctrlKey) return;
      if (event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      session.versions.flush();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [session]);

  // A hidden tab runs no frame, so everything is written before the leave.
  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') session.leavePage(false);
    };
    const onPageShow = ({ persisted }: PageTransitionEvent): void => {
      if (persisted) session.comeBack();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', session.endPage);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', session.endPage);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [session]);

  useLayoutEffect(() => session.facts.show(), [session]);
}
