/**
 * Ranking of the command palette.
 *
 * One list answers one query. A note whose name holds every word of the query
 * comes first, because a person who types a name wants that note. A note that
 * matches in its text follows, with the part of the note that matched. A note
 * is never listed twice, whatever the source of the match was. Actions match
 * on their own words and sit under the notes.
 *
 * The content matches arrive already ranked, this device first and the server
 * after it, so this module keeps the order it was given.
 *
 * Every action names its glyph here, and the palette, the sidebar and the
 * menus draw that one glyph, so one action never shows two marks.
 *
 * An action either runs at once or opens a second step: a list of choices
 * in the same palette, with the same search field and the same keys, such as
 * the templates of Insert from template.
 */
import {
  foldText,
  inFolder,
  nameScore,
  nameWords,
  queryParts,
  readFilters,
  signalBoost,
  type ExcerptPart,
  type NameWords,
  type NoteSignals,
  type Task,
} from '@tidynotebook/core';
import type { FormatActionId } from '@tidynotebook/editor';
import type { FormatPaletteRow } from './format-toolbar.ts';
import { baseNameOf, displayNoteName, folderOf } from './note-name.ts';

/** One note the palette can open. */
export type PaletteNote = {
  readonly fileId: string;
  readonly path: string;
  readonly updatedAt: string;
};

/** One content match from the local index or from the server. */
export type PaletteHit = {
  readonly fileId: string;
  readonly path: string;
  readonly excerpt: readonly ExcerptPart[];
  /** The version of the note that matched. */
  readonly revisionId?: string | undefined;
};

/** One ranked row of the note part of the list. */
export type NoteMatch = {
  readonly fileId: string;
  readonly path: string;
  /** The matching part of the note, when the match was in its text. */
  readonly excerpt: readonly ExcerptPart[] | null;
};

/** What one note row of the palette shows. */
export type PaletteNoteLabel = {
  /** The name of the note, which is the title of the row. */
  readonly name: string;
  /** The folder of the note, or `null` at the top of the workspace. */
  readonly folder: string | null;
};

/**
 * The name and the folder of one note row.
 *
 * The title is the name alone and the folder is the quiet fact at the end of
 * the row, so two notes of one name in two folders read apart and no row
 * says its folder twice. The row showed the whole path as its title before,
 * and the folder again at its end.
 */
export function paletteNoteLabel(path: string): PaletteNoteLabel {
  const folder = folderOf(path);
  return {
    name: displayNoteName(baseNameOf(path)),
    folder: folder === '' ? null : folder,
  };
}

export function rankTasks(
  query: string,
  tasks: readonly Task[],
  limit: number,
) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const names: { task: Task; excerpt: string }[] = [];
  const descriptions: typeof names = [];
  for (const task of tasks) {
    if (task.trashedAt) continue;
    if (task.title.toLocaleLowerCase().includes(needle)) {
      names.push({ task, excerpt: '' });
      continue;
    }
    const text = task.description.replace(/\s+/g, ' ');
    const match = text.toLocaleLowerCase().indexOf(needle);
    if (match < 0) continue;
    const start = Math.max(0, match - 16);
    descriptions.push({
      task,
      excerpt: (start === 0 ? '' : '…') + text.slice(start),
    });
  }
  return [...names, ...descriptions].slice(0, limit);
}

/**
 * Joins server and local content hits, keeping one row per note.
 *
 * The hits of the device keep their order and the server adds only the notes
 * that the device did not find, after them. The device answers in a few
 * milliseconds, so the later answer of the server moves no row.
 */
export function mergeHits(
  remote: readonly PaletteHit[],
  local: readonly PaletteHit[],
): readonly PaletteHit[] {
  const found = new Set(local.map((hit) => hit.fileId));
  return [...local, ...remote.filter((hit) => !found.has(hit.fileId))];
}

/**
 * The content hits that the palette shows for one query.
 *
 * A newer device answer, after the warm up or a change of a note, replaces
 * the device hits of the first answer, and then takes the server hits, so an
 * early hit keeps no slot that the full answer ranks lower. It shows at once,
 * also when the first answer showed nothing and the server did not answer.
 *
 * A device hit of a note that `known` lacks is left out: it can come from
 * notes of another account or workspace that reached the worker late. It
 * shows once the list holds the note, such as a new note that reached the
 * device search before the list. The server answers for the workspace of
 * its request, so its hits stay.
 */
export function shownHits(
  first: readonly PaletteHit[],
  newerDevice: readonly PaletteHit[] | null,
  server: readonly PaletteHit[],
  known: ReadonlySet<string>,
): readonly PaletteHit[] {
  const shown = newerDevice === null ? first : mergeHits(server, newerDevice);
  const fromServer = new Set(server.map((hit) => hit.fileId));
  return shown.filter(
    (hit) => known.has(hit.fileId) || fromServer.has(hit.fileId),
  );
}

/**
 * The server hits that add to an answer of the device.
 *
 * A device that read all its notes knows better than the server which of them
 * match: it has the words that no save sent yet, and it reads quotes. The
 * server then answers only for the notes that the device does not hold, or
 * holds in another version, such as before the change of another device
 * arrives.
 */
export function serverHits(
  server: readonly PaletteHit[],
  device: {
    readonly complete: boolean;
    readonly holds: ReadonlyMap<string, string>;
  } | null,
): readonly PaletteHit[] {
  if (device === null || !device.complete) return server;
  return server.filter(
    (hit) => device.holds.get(hit.fileId) !== hit.revisionId,
  );
}

/** The content matches of one query, and whether the server answered. */
export type ContentSearch = {
  readonly hits: readonly PaletteHit[];
  /** True when the server was not asked or did not answer. */
  readonly offline: boolean;
};

/**
 * Searches the text of the notes on this device and on the server at once.
 *
 * Each source answers on its own, and the first source that finds a match
 * shows it at once through `showEarly`, so a fast device does not wait for
 * the server. The search of this device loads its module when it runs, and
 * a module that does not arrive dropped the hits of the server as well.
 * `server` is `null` when the browser is offline.
 */
export async function searchContent(
  device: () => Promise<readonly PaletteHit[]>,
  server: (() => Promise<readonly PaletteHit[]>) | null,
  showEarly?: (result: ContentSearch) => void,
): Promise<ContentSearch> {
  let settled = 0;
  const early =
    (sources: number) =>
    (hits: readonly PaletteHit[]): readonly PaletteHit[] => {
      settled += 1;
      if (settled < sources && hits.length > 0)
        showEarly?.({ hits, offline: false });
      return hits;
    };
  const sources = server === null ? 1 : 2;
  const remoteRead =
    server === null
      ? Promise.resolve(null)
      : Promise.resolve().then(server).then(early(sources));
  const [local, remote] = await Promise.allSettled([
    Promise.resolve().then(device).then(early(sources)),
    remoteRead,
  ]);
  const localHits = local.status === 'fulfilled' ? local.value : [];
  const remoteHits = remote.status === 'fulfilled' ? (remote.value ?? []) : [];
  return {
    hits: mergeHits(remoteHits, localHits),
    offline: server === null || remote.status === 'rejected',
  };
}

/**
 * Ranks the notes for one query.
 *
 * An empty query answers the most recently changed notes, which is what a
 * person wants when they open the palette to move somewhere. A note whose
 * path holds the query as it is typed, but that no search found, comes last:
 * such a note can wait for its text on this device.
 *
 * The path of a note answers a filter such as `in:Projects` here. Each other
 * filter reads what a note holds, so the hits of the device answer it alone.
 */
export function rankNotes(
  query: string,
  notes: readonly PaletteNote[],
  hits: readonly PaletteHit[],
  limit: number,
  signals: ReadonlyMap<string, NoteSignals> = new Map(),
  now: number = Date.now(),
): readonly NoteMatch[] {
  const index = noteIndex(notes);
  const { text, filters, open } = readFilters(query, now);
  const folders = filters.filter((filter) => filter.kind === 'in');
  if (folders.length < filters.length)
    return hits.slice(0, limit).map(hitMatch);
  const inside = (path: string): boolean =>
    folders.every(({ folder, not }) => inFolder(path, folder) !== not);
  if (text === '') {
    if (filters.length === 0 && open.length > 0) return [];
    return index.recent
      .filter((note) => folders.length === 0 || inside(foldText(note.path)))
      .slice(0, limit)
      .map(nameMatch);
  }

  const parts = queryParts(text);
  const byName: { readonly note: PaletteNote; readonly score: number }[] = [];
  for (const { note, name, path } of index.names) {
    const score = inside(path) ? nameScore(parts, name) : null;
    if (score !== null)
      byName.push({
        note,
        score: score * signalBoost(signals.get(note.fileId), now),
      });
  }
  byName.sort(
    (left, right) =>
      right.score - left.score || (left.note.path < right.note.path ? -1 : 1),
  );

  const listed = new Set(byName.map(({ note }) => note.fileId));
  const byContent: NoteMatch[] = [];
  for (const hit of hits) {
    if (listed.has(hit.fileId) || !inside(foldText(hit.path))) continue;
    listed.add(hit.fileId);
    byContent.push(hitMatch(hit));
  }
  const ranked = [...byName.map(({ note }) => nameMatch(note)), ...byContent];
  if (ranked.length >= limit) return ranked.slice(0, limit);
  const needle = foldText(text).trim();
  const byPath = index.names.filter(
    ({ note, path }) =>
      !listed.has(note.fileId) && path.includes(needle) && inside(path),
  );
  return [...ranked, ...byPath.map(({ note }) => nameMatch(note))].slice(
    0,
    limit,
  );
}

function hitMatch({ fileId, path, excerpt }: PaletteHit): NoteMatch {
  return { fileId, path, excerpt: excerpt.length === 0 ? null : excerpt };
}

function nameMatch(note: PaletteNote): NoteMatch {
  return { fileId: note.fileId, path: note.path, excerpt: null };
}

/** The folded names and the recent order of one list of notes. */
type NoteIndex = {
  readonly names: readonly {
    readonly note: PaletteNote;
    readonly name: NameWords;
    readonly path: string;
  }[];
  readonly recent: readonly PaletteNote[];
};

const noteIndexes = new WeakMap<readonly PaletteNote[], NoteIndex>();

/**
 * The index of one list of notes, built once for the list and not for each
 * key: a keystroke then reads folded names, and an empty query reads the
 * recent order, with no case fold or date parse of every note.
 */
function noteIndex(notes: readonly PaletteNote[]): NoteIndex {
  const known = noteIndexes.get(notes);
  if (known !== undefined) return known;
  const recent = notes
    .map((note) => ({ note, time: Date.parse(note.updatedAt) }))
    .sort((left, right) => right.time - left.time)
    .map((entry) => entry.note);
  const index = {
    names: notes.map((note) => ({
      note,
      name: nameWords(displayNoteName(baseNameOf(note.path))),
      path: foldText(note.path),
    })),
    recent,
  };
  noteIndexes.set(notes, index);
  return index;
}

/** What the device knows of the use of each note, for the ranking. */
export function noteSignals(
  notes: readonly PaletteNote[],
  opened: ReadonlyMap<
    string,
    { readonly openedAt: number; readonly opens: number }
  >,
): ReadonlyMap<string, NoteSignals> {
  return new Map(
    notes.map((note) => {
      const open = opened.get(note.fileId);
      const changedAt = Date.parse(note.updatedAt);
      return [
        note.fileId,
        {
          changedAt: Number.isNaN(changedAt) ? null : changedAt,
          openedAt: open?.openedAt ?? null,
          opens: open?.opens ?? 0,
        },
      ];
    }),
  );
}

/**
 * The name of the glyph that one action carries.
 *
 * An action shows the same glyph wherever it appears: in the sidebar, in a
 * menu and in the command palette. The name is the one fact that decides it, so
 * these lists name every action glyph of the application. A name and not a
 * component, because this module is pure and holds no JSX.
 *
 * `shell/action-icons.tsx` draws the names of the frame, which are in the
 * start, and `shell/every-action-icon.tsx` draws all of them.
 */
export const frameIconNames = [
  'app-access',
  'collapse-all',
  'copy-link',
  'delete',
  'duplicate',
  'expand-all',
  'export',
  'history',
  'favourite',
  'keyboard',
  'move',
  'move-down',
  'move-to-trash',
  'move-up',
  'new-folder',
  'new-note',
  'new-workspace',
  'open',
  'publish',
  'rename',
  'settings',
  'sign-out',
  'sort',
  'theme-dark',
  'theme-light',
  'theme-system',
  'trash',
] as const;

/** One glyph of {@link frameIconNames}. */
export type FrameIconName = (typeof frameIconNames)[number];

/** The glyphs of every action. */
export const actionIconNames = [
  ...frameIconNames,
  'align-center',
  'align-left',
  'align-right',
  'bold',
  'bullet-list',
  'copy-markdown',
  'filter',
  'print',
  'heading-one',
  'heading-three',
  'heading-two',
  'highlight',
  'image',
  'inline-code',
  'insert-link',
  'italic',
  'move-left',
  'move-right',
  'ordered-list',
  'published-links',
  'share',
  'accounts',
  'quote',
  'sidebar',
  'strikethrough',
  'table',
  'table-add-column',
  'table-add-row',
  'table-remove-column',
  'table-remove-row',
  'table-remove',
  'task-list',
  'template',
  'today',
  'previous-day',
  'next-day',
  'workspace',
] as const;

/** One glyph of {@link actionIconNames}. */
export type ActionIconName = (typeof actionIconNames)[number];

/** One row of the list that the second step of an action shows. */
export type PaletteChoice = {
  readonly id: string;
  readonly label: string;
  /** A quiet fact at the end of the row, such as a folder, or `null`. */
  readonly detail: string | null;
};

/** What the second step of an action lists. */
export type PaletteChoices =
  | { readonly status: 'loading'; readonly label: string }
  /** The choices cannot be read, for the one reason this sentence states. */
  | { readonly status: 'unavailable'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly choices: readonly PaletteChoice[];
      /** A quiet sentence above the list, such as a list that is partial. */
      readonly notice: string | null;
    };

/**
 * The second step of an action: the palette lists choices and runs the one
 * that a person chooses.
 */
export type PalettePick = {
  /** The words of the search field while the palette lists the choices. */
  readonly placeholder: string;
  /**
   * What the step lists. The palette asks for it when the step opens, so a
   * closed palette builds no list.
   */
  readonly choices: () => PaletteChoices;
  /** The empty state when there is no choice at all. */
  readonly empty: {
    readonly title: string;
    readonly description: string;
    /** The one action that fills the list, or `null`. */
    readonly action: {
      readonly label: string;
      readonly run: () => void;
    } | null;
  };
  /** The sentence when the query matches no choice. */
  readonly noMatch: string;
  readonly choose: (id: string) => void;
  /**
   * True when a choice goes into the search field, by its identifier, and the
   * palette goes back to its list of notes in place of a run of `choose`.
   */
  readonly fillsField?: true;
};

/** What every action states, whether it runs at once or opens a step. */
type PaletteActionBase = {
  readonly id: string;
  readonly label: string;
  /** Extra words that also find this action, such as "palette" or "dark". */
  readonly keywords?: string | undefined;
  /**
   * True for an action that takes something away. Its keywords count only as
   * whole words, no guess offers it, and Enter runs it only after a person
   * marked it.
   */
  readonly careful?: true | undefined;
  /** The glyph of this action, which every other surface shows as well. */
  readonly icon: ActionIconName;
  /** The key line of this action, when a key runs it as well. */
  readonly keys?: string | undefined;
};

/** One action the palette can run, at once or through a list of choices. */
export type PaletteAction = PaletteActionBase &
  (
    | { readonly run: () => void; readonly pick?: undefined }
    | { readonly run?: undefined; readonly pick: PalettePick }
  );

/**
 * The palette rows of the formatting tools of the caret.
 *
 * The caller reads `rows` when the palette opens, because the tools change
 * with the caret and a list that a render built kept the tools of an
 * earlier caret.
 */
export function formatPaletteActions(
  rows: readonly FormatPaletteRow[],
  format: (action: FormatActionId) => void,
): readonly PaletteAction[] {
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    keywords: row.keywords,
    icon: row.icon,
    keys: row.keys,
    run: (): void => {
      format(row.action);
    },
  }));
}

/**
 * The choices of a step that match the query.
 *
 * A choice whose name matches comes first, the earlier match before the
 * later one, and a choice whose detail alone matches follows, so a person
 * who types the name of a folder finds every choice in it. An empty query
 * keeps the order of the caller, and so does a tie.
 */
export function rankChoices(
  query: string,
  choices: readonly PaletteChoice[],
): readonly PaletteChoice[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return choices;
  const byLabel = choices
    .map((choice, order) => ({
      choice,
      order,
      at: choice.label.toLowerCase().indexOf(needle),
    }))
    .filter((entry) => entry.at >= 0)
    .sort((left, right) => left.at - right.at || left.order - right.order)
    .map((entry) => entry.choice);
  const named = new Set(byLabel);
  const byDetail = choices.filter(
    (choice) =>
      !named.has(choice) &&
      (choice.detail ?? '').toLowerCase().includes(needle),
  );
  return [...byLabel, ...byDetail];
}

/** A count of results as a whole phrase, for example `1 result`. */
export function resultCount(count: number): string {
  return count === 1 ? '1 result' : `${String(count)} results`;
}

/**
 * What a screen reader announces about the second step of an action.
 *
 * The field keeps the focus when a step opens, so the change of its label
 * alone is not announced. The palette reads this sentence into a polite live
 * region instead: the name of the step, then what it lists now.
 */
export function pickAnnouncement(
  label: string,
  pick: PalettePick,
  choices: PaletteChoices,
  matches: number,
): string {
  if (choices.status === 'loading') return `${label}. ${choices.label}`;
  if (choices.status === 'unavailable') return `${label}. ${choices.message}`;
  const notice = choices.notice === null ? '' : ` ${choices.notice}`;
  if (choices.choices.length === 0)
    return choices.notice === null
      ? `${label}. ${pick.empty.title}. ${pick.empty.description}`
      : `${label}.${notice}`;
  if (matches === 0) return `${label}. ${pick.noMatch}`;
  return `${label}. ${resultCount(matches)}.${notice}`;
}

/**
 * The row that the palette marks, from the row a person last chose.
 *
 * The list changes under the pointer and under each keystroke, so the chosen
 * place can stand past the end of a shorter list. The mark then falls on the
 * last row. With no choice the mark falls on `firstRow`, which is `-1` when
 * no row may take the mark by itself, such as a lone suggestion.
 */
export function activeRowIndex(
  selected: number,
  rowCount: number,
  firstRow = 0,
): number {
  if (rowCount === 0) return -1;
  if (selected < 0) return firstRow < 0 ? -1 : Math.min(firstRow, rowCount - 1);
  return Math.min(selected, rowCount - 1);
}
