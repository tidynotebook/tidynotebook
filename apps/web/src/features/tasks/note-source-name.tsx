import { baseNameOf, displayNoteName } from '../../lib/note-name.ts';
import { useFiles } from '../../shell/files-context.ts';

/** The name of the note of a task, for a note that this device lists. */
export function NoteSourceName({ fileId }: { fileId: string }) {
  const note = useFiles().notes.find((item) => item.fileId === fileId);
  return (
    <span className="truncate">
      {note ? displayNoteName(baseNameOf(note.path)) : 'Note'}
    </span>
  );
}
