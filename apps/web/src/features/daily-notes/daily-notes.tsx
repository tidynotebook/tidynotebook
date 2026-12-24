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
import { isLocalStorageError, type LocalStore } from '@tidynotebook/sync';
import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { useFiles, type FilesValue } from '../../shell/files-context.ts';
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

/** What one open of a daily note asks for. */
type DailyNoteOpening = {
  readonly date: CalendarDate;
  readonly replace: boolean;
  readonly heard: DailyNoteListener | undefined;
  /** Hears whether the note opened. */
  readonly ended: (opened: boolean) => void;
};

type DailyNotePlace = {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
};

/**
 * The note of a date on this device, or `null`. The list of the frame is
 * bounded, and a note of this device that no list has read yet is still the
 * note of its date.
 */
async function findDailyNote(
  { store, accountId, workspaceId }: DailyNotePlace,
  listed: FilesValue['notes'],
  date: CalendarDate,
  settings: DailyNoteSettings,
): Promise<string | null> {
  const found = dailyNoteOf(listed, date, settings);
  if (found !== null) return found;
  const local = await store
    .listLocalFiles(accountId, workspaceId)
    .catch(() => []);
  return dailyNoteOf(
    local.filter((file) => file.kind === 'note' && !file.deleted),
    date,
    settings,
  );
}

/**
 * Makes the note of a date with the text of its template. The placeholders of
 * the template take the date and the name of this note and the time of now,
 * once, and the note stores the result.
 */
async function makeDailyNote(
  { store, accountId, workspaceId }: DailyNotePlace,
  path: string,
  date: CalendarDate,
  templateId: string | null,
): Promise<{ readonly fileId: string } | { readonly problem: string }> {
  const text =
    templateId === null
      ? ''
      : await import('../../shell/note-text.ts')
          .then(({ readNoteText }) =>
            readNoteText(store, accountId, workspaceId, templateId),
          )
          .catch(() => null);
  if (text === null) return { problem: dailyNoteProblems.template };
  try {
    const { writeNewNote } = await import('../notes/create-workspace-note.ts');
    return {
      fileId: await writeNewNote(
        store,
        accountId,
        workspaceId,
        path,
        text,
        date,
      ),
    };
  } catch (failure: unknown) {
    return {
      problem:
        isLocalStorageError(failure) && failure.kind === 'quota'
          ? dailyNoteProblems.quota
          : dailyNoteProblems.write,
    };
  }
}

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
  const opening = useRef(false);
  // An open that came while the settings were loading, which runs as soon as
  // they arrive.
  const pendingOpen = useRef<DailyNoteOpening | null>(null);

  // What a lookup and a new note read, kept current for the async open.
  const live = useRef({ store, accountId, workspaceId, settings, files });
  live.current = { store, accountId, workspaceId, settings, files };

  const openDate = useCallback(
    async (
      date: CalendarDate,
      replace: boolean,
      heard?: DailyNoteListener,
    ): Promise<boolean> => {
      if (opening.current) return false;
      const { store, accountId, workspaceId, settings, files } = live.current;
      if (store === null || accountId === null) {
        setOpenProblem(dailyNoteProblems.storage);
        return false;
      }
      // The path of a date comes from the layout of the member, so an open
      // waits for the settings, and it cannot happen without them.
      if (settings.status === 'loading') {
        pendingOpen.current?.ended(false);
        return new Promise((ended) => {
          pendingOpen.current = { date, replace, heard, ended };
        });
      }
      if (settings.status === 'unavailable') {
        setOpenProblem(dailyNoteProblems.settings);
        return false;
      }
      const layout = settings.settings;
      const path = dailyNotePath(date, layout);
      const place = { store, accountId, workspaceId };
      opening.current = true;
      setOpenProblem(null);
      try {
        const address = `/w/${workspaceId}/notes/`;
        const found = await findDailyNote(place, files.notes, date, layout);
        if (found !== null) {
          openedDaily(found, replace);
          heard?.(found, path);
          await navigate(address + found, { replace });
          return true;
        }
        const templateId = effectiveTemplateId(layout, files.notes);
        const state = { noteMadeAt: Date.now() };
        const made = await makeDailyNote(place, path, date, templateId);
        if ('problem' in made) {
          setOpenProblem(made.problem);
          return false;
        }
        if (templateId !== null && !replace) track('template.applied', {});
        openedDaily(made.fileId, replace);
        heard?.(made.fileId, path);
        await navigate(address + made.fileId, { replace, state });
        return true;
      } finally {
        opening.current = false;
      }
    },
    [navigate],
  );

  useEffect(() => {
    if (settings.status === 'loading') return;
    const pending = pendingOpen.current;
    pendingOpen.current = null;
    if (pending !== null)
      void openDate(pending.date, pending.replace, pending.heard).then(
        pending.ended,
      );
  }, [settings.status, openDate]);
  useEffect(() => () => pendingOpen.current?.ended(false), []);

  const open = useCallback<DailyNotesValue['open']>(
    (date, heard) => openDate(date, false, heard),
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
  const waiting = files.loading || store === null;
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
      void openDate(today(zone), true);
  }, [location.key, waiting, settings, openDate, startView, zone]);

  const value = useMemo<DailyNotesValue>(
    () => ({ settings, save, saveProblem, open, waiting, openProblem }),
    [settings, save, saveProblem, open, waiting, openProblem],
  );
  return (
    <DailyNotesContext.Provider value={value}>
      {children}
    </DailyNotesContext.Provider>
  );
}
