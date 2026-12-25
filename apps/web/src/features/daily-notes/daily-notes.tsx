/**
 * The daily notes of the open workspace.
 *
 * One provider in the frame holds the settings of the member and the one way
 * to open the note of a date, so the Daily notes page, the command palette,
 * the sidebar and the start of the application all open a date the same way.
 * The rules live in `lib/daily-note.ts` and `@tidynotebook/core`; this module
 * reads the stores and the server and holds no rule of its own.
 *
 * The note of a date is the live note at its path. When there is none, the
 * device makes the note at that path with the text of the template, as New
 * note makes an empty one, and its create waits in the queue at once. The
 * settings come from the server, and this device keeps the last answer in
 * browser settings through the one hook of member settings, so a start with no
 * connection still knows them. The template fills through the one engine of
 * `@tidynotebook/core`.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  getDailyNoteSettings,
  updateDailyNoteSettings,
} from '@tidynotebook/api-client';
import {
  dailyNotePath,
  type CalendarDate,
  type DailyNoteSettings,
} from '@tidynotebook/core';
import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useMemberSettings } from '../../shell/member-settings.ts';
import { useRoutePage } from '../../shell/route-page.ts';
import {
  dailyNoteOf,
  dailyNoteProblems,
  dailyNoteSettingsName,
  effectiveTemplateId,
  formatCachedSettings,
  opensTodayAtStart,
  startOpensDailyNote,
  isApplicationLaunch,
  launchedOnNoteList,
  parseCachedSettings,
  settingsProblem,
} from '../../lib/daily-note.ts';
import { opensNote } from '../../lib/note-typing.ts';
import { openedDaily, track } from '../../lib/product-analytics.ts';
import {
  settingsAnswer,
  type MemberSettingsSource,
} from '../../lib/member-settings.ts';
import { today } from './account-day.ts';
import {
  type DailyNoteListener,
  type DailyNotesValue,
  DailyNotesContext,
} from './daily-notes-context.ts';
import type { localDailyNote } from './make-daily-note.ts';
import { createOneOpening, unlessLaterCommand } from './one-opening.ts';
import { usePendingOpen } from './pending-open.ts';

/** The settings that one answer of the server states. */
function settingsOfAnswer(answer: DailyNoteSettings): DailyNoteSettings {
  return {
    templateFileId: answer.templateFileId,
    openOnStart: answer.openOnStart,
    folder: answer.folder,
    format: answer.format,
  };
}

/** How the daily note settings read, write and cache themselves. */
const dailyNoteSettingsSource: MemberSettingsSource<DailyNoteSettings> = {
  name: dailyNoteSettingsName,
  read: async (workspaceId) =>
    settingsAnswer(
      await getDailyNoteSettings({ path: { workspaceId } }),
      settingsOfAnswer,
    ),
  write: async (workspaceId, settings) => {
    const answer = settingsAnswer(
      await updateDailyNoteSettings({
        path: { workspaceId },
        body: settingsOfAnswer(settings),
      }),
      settingsOfAnswer,
    );
    if (answer.kind !== 'refused')
      track('settings.changed', { setting: 'daily_notes' });
    return answer;
  },
  encode: formatCachedSettings,
  decode: parseCachedSettings,
  refusal: (status, error) => settingsProblem(status, problemMessage(error)),
};

/** How long an open waits for settings that do not arrive. */
const settingsWaitMs = 5000;

/** Loads the code that finds or makes a note when a date needs it. */
const loadedDailyNote = (...place: Parameters<typeof localDailyNote>) =>
  import('./make-daily-note.ts').then(
    ({ localDailyNote }) => localDailyNote(...place),
    () => ({ problem: dailyNoteProblems.write }),
  );

const isFree = (): boolean => !opensNote();

/** Holds the daily notes of the open workspace for every screen of the frame. */
export function DailyNotesProvider({
  workspaceId,
  children,
}: {
  readonly workspaceId: string;
  readonly children: ReactNode;
}): ReactNode {
  const navigate = useNavigate();
  const location = useLocation();
  const page = useRoutePage();
  const session = useSession();
  const { store } = useLocalStore();
  const files = useFiles();
  const accountId = session.account?.accountId ?? null;
  const startView = session.account?.preferences.startView;
  const zone = session.account?.preferences.tasks?.timeZone ?? null;
  const { settings, save, saveProblem } = useMemberSettings(
    dailyNoteSettingsSource,
    accountId,
    workspaceId,
  );
  const [openProblem, setOpenProblem] = useState<string | null>(null);
  const [opening] = useState(createOneOpening);
  // An open that came while the settings or the notes were loading runs as
  // soon as they arrive.
  const { hold, take, cancel } = usePendingOpen();

  // What a lookup and a new note read, kept current for the async open.
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const facts = { store, accountId, workspaceId, readOnly, settings, files };
  const live = useRef(facts);
  live.current = facts;

  const openDate = useCallback(
    async (
      date: CalendarDate,
      replace: boolean,
      heard: DailyNoteListener,
    ): Promise<boolean> => {
      const joined = opening.join(date, heard);
      if (joined !== null) return joined;
      const { store, accountId, workspaceId, readOnly, settings, files } =
        live.current;
      if (store === null || accountId === null) {
        setOpenProblem(dailyNoteProblems.storage);
        return false;
      }
      // The path of a date comes from the layout of the member, so an open
      // waits for the settings, and it cannot happen without them.
      if (settings.status === 'loading')
        return hold(
          { date, replace, heard },
          {
            after: settingsWaitMs,
            run: () => setOpenProblem(dailyNoteProblems.settings),
          },
        );
      if (settings.status === 'unavailable') {
        setOpenProblem(dailyNoteProblems.settings);
        return false;
      }
      const layout = settings.settings;
      const listed = dailyNoteOf(files.notes, date, layout);
      // The note of the date or its template can be in a list that did not
      // arrive yet, and a second note of the date is a conflict.
      if (listed === null && !files.complete)
        return hold({ date, replace, heard });
      const path = dailyNotePath(date, layout);
      const templateId = effectiveTemplateId(layout, files.notes);
      const state = { noteMadeAt: Date.now() };
      setOpenProblem(null);
      return opening.run(date, heard, async (tell) => {
        const note =
          listed === null
            ? await loadedDailyNote(
                { store, accountId, workspaceId, readOnly },
                date,
                layout,
                path,
                templateId,
              )
            : { fileId: listed, made: false };
        if ('problem' in note) {
          setOpenProblem(note.problem);
          return false;
        }
        const { fileId, made } = note;
        if (tell(fileId, path) === false) return false;
        if (made && templateId !== null && !replace)
          track('template.applied', {});
        openedDaily(fileId, replace);
        await navigate(
          `/w/${workspaceId}/notes/${fileId}`,
          made ? { replace, state } : { replace },
        );
        return true;
      });
    },
    [navigate, hold, opening],
  );

  useEffect(() => {
    if (settings.status === 'loading') return;
    const pending = take();
    if (pending !== null)
      void openDate(pending.date, pending.replace, pending.heard).then(
        pending.ended,
      );
  }, [settings.status, files.complete, openDate, take]);

  const open = useCallback<DailyNotesValue['open']>(
    (date, heard) => openDate(date, false, unlessLaterCommand(heard)),
    [openDate],
  );

  // The note of today opens at start, once for each load of the frame, when
  // the first page was the bare note list and the person has not moved since.
  // An address with a search or a hash, such as an open Settings section, is
  // a deep link and wins.
  const start = useRef({
    key: location.key,
    onNoteList: launchedOnNoteList({
      page,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
      applicationStart: isApplicationLaunch(location.state),
    }),
    decided: false,
  });
  // The start asks nobody, so it waits for the server without a limit.
  const waiting = files.loading || !files.complete || store === null;
  useEffect(() => {
    const first = start.current;
    if (first.decided) return;
    const stillOnStart = location.key === first.key;
    if (
      first.onNoteList &&
      stillOnStart &&
      (waiting || settings.status === 'loading')
    )
      return;
    first.decided = true;
    if (
      opensTodayAtStart({
        openOnStart:
          settings.status === 'ready' &&
          startOpensDailyNote(startView, settings.settings.openOnStart),
        startedOnNoteList: first.onNoteList,
        stillOnStart,
      })
    )
      void openDate(today(zone), true, unlessLaterCommand(isFree));
  }, [location.key, waiting, settings, openDate, startView, zone]);

  const value = useMemo<DailyNotesValue>(
    () => ({ settings, save, saveProblem, open, cancel, waiting, openProblem }),
    [settings, save, saveProblem, open, cancel, waiting, openProblem],
  );
  return (
    <DailyNotesContext.Provider value={value}>
      {children}
    </DailyNotesContext.Provider>
  );
}
