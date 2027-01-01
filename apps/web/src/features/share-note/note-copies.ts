/** The two copies of a note that a person can give to another person. */
import { getAttachmentRevision } from '@tidynotebook/api-client';
import {
  isIdentifier,
  loadNoteFile,
  wikiLinkResolver,
  type NoteFileOptions,
} from '@tidynotebook/markdown';
import {
  defaultThemeFor,
  noteElementLook,
  noteFileLook,
  themeProperties,
} from '@tidynotebook/ui';
import type { LocalStore } from '@tidynotebook/sync';
import { cleanPictureBlob } from '../../lib/clean-picture.ts';
import { baseNameOf, displayNoteName } from '../../lib/note-name.ts';
import { readerPathPrefix } from '../../lib/reader-path.ts';
import { pictureRevision } from '../editor/attachment-reader.ts';
import { notePage } from './note-page.ts';
import { pictureData } from './picture-data.ts';
import { isOwnSheet, usedStyles } from './used-styles.ts';

const pictureWaitMs = 30_000;

export type NoteCopyInput = {
  readonly text: string;
  readonly path: string;
  readonly workspaceId: string;
  readonly store: LocalStore;
  readonly accountId: string;
  readonly recentAttachments: ReadonlyMap<string, string>;
};

export type NoteHtmlFile = {
  readonly file: File;
  /** Why pictures are not in the file, or an empty text. */
  readonly left: string;
};

export const noteNameOf = (path: string): string =>
  displayNoteName(baseNameOf(path));

async function optionsFor(input: NoteCopyInput): Promise<NoteFileOptions> {
  const files = input.text.includes('[[')
    ? await input.store.listLocalFiles(input.accountId, input.workspaceId)
    : [];
  return {
    path: input.path,
    resolve: wikiLinkResolver(
      files.filter(({ deleted }) => !deleted).map(({ path }) => path),
    ),
    application: {
      origin: window.location.origin,
      publicPath: readerPathPrefix,
    },
  };
}

export async function noteMessageOf(input: NoteCopyInput): Promise<string> {
  const [{ noteMessage }, options] = await Promise.all([
    loadNoteFile(),
    optionsFor(input),
  ]);
  return noteMessage(input.text, options);
}

/** The data of each picture that loads, by the key of the page. */
async function picturesOf(
  { store, accountId, workspaceId, recentAttachments }: NoteCopyInput,
  keys: readonly string[],
  read: (revisionId: string) => Promise<string>,
): Promise<ReadonlyMap<string, string>> {
  const shown = new Map<string, string>();
  if (keys.length === 0) return shown;
  const files = await store.listLocalFiles(accountId, workspaceId);
  for (const key of keys) {
    const revisionId = isIdentifier(key)
      ? key
      : pictureRevision(key, files, recentAttachments);
    if (revisionId === null) continue;
    try {
      shown.set(key, await read(revisionId));
    } catch {
      // The words of the picture stay, and the person gets a message.
    }
  }
  return shown;
}

export async function noteHtmlFile(
  input: NoteCopyInput,
  signal: AbortSignal,
): Promise<NoteHtmlFile> {
  const [{ noteFile }, options] = await Promise.all([
    loadNoteFile(),
    optionsFor(input),
  ]);
  const note = await noteFile(input.text, options, noteElementLook);
  signal.throwIfAborted();
  const pictures = pictureData();
  const pictureSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(pictureWaitMs),
  ]);
  const shown = await picturesOf(input, note.pictures, (revisionId) =>
    pictures.read(async () => {
      const { data } = await getAttachmentRevision({
        path: { workspaceId: input.workspaceId, revisionId },
        signal: pictureSignal,
      });
      if (data === undefined) throw new Error('The picture did not load.');
      return cleanPictureBlob(data);
    }),
  );
  signal.throwIfAborted();
  const name = noteNameOf(input.path);
  const withStyles = (css: string): string =>
    notePage({
      name,
      body,
      css,
      look: noteFileLook,
      light: themeProperties(defaultThemeFor('light')),
      dark: themeProperties(defaultThemeFor('dark')),
    });
  const body = note.body((key) => shown.get(key));
  const page = withStyles(
    usedStyles(
      new DOMParser().parseFromString(withStyles(''), 'text/html'),
      Array.from(document.styleSheets).filter((sheet) =>
        isOwnSheet(sheet, window.location.origin),
      ),
    ),
  );
  return {
    file: new File([page], `${name}.html`, { type: 'text/html' }),
    left: pictures.left(note.pictures.length, shown.size),
  };
}
