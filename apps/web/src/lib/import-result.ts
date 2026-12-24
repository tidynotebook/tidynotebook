/**
 * The sentence that an import of a workspace answers with.
 *
 * An import writes the notes and the pictures of an archive and leaves out
 * every other file: the settings of a tool, such as the `.obsidian` folder,
 * and every other kind of file. The sentence counts what came in and names
 * what stayed out, so nothing is left out in silence.
 */

/** What one import answered, as the contract states it. */
export type ImportResult = {
  readonly notes: number;
  readonly attachments: number;
  readonly skipped: {
    readonly files: number;
    readonly kinds: readonly string[];
  };
};

/** A count with its noun, for example `1 note` and `3 notes`. */
export function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** The words of one kind of a file that an import left out. */
function kindWords(kind: string): string {
  if (kind === 'settings') return 'settings of an app';
  if (kind === 'file') return 'files with no type';
  return `.${kind}`;
}

/** The notes and the images of an import, without a kind that has none. */
export function notesAndImages(notes: number, images: number): string {
  return images === 0
    ? counted(notes, 'note', 'notes')
    : notes === 0
      ? counted(images, 'image', 'images')
      : `${counted(notes, 'note', 'notes')} and ${counted(images, 'image', 'images')}`;
}

/** The sentence of one import. */
export function importResultSentence(result: ImportResult): string {
  const written = `Imported ${notesAndImages(result.notes, result.attachments)}.`;
  if (result.skipped.files === 0) return written;
  const kinds = result.skipped.kinds.map(kindWords).join(', ');
  return `${written} Left out ${counted(result.skipped.files, 'file', 'files')} that a note cannot hold: ${kinds}.`;
}
