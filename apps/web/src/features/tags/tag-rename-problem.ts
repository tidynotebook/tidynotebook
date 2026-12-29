import { problemMessage } from '../../app/problem-message.ts';
import { problemCode, problemStatus } from '../../lib/problem-text.ts';
import { renameProblemText } from '../../lib/tag-rename.ts';

/** Only a rename of a tag meets these, so the first screen does not load them. */
const sentences: Readonly<Record<string, string>> = {
  tag_rename_open:
    'Another tag is renamed now. Wait until that is complete, then try again.',
  tag_rename_limit:
    'This workspace has 10 renames that can be undone. Undo one, or wait until the time of the oldest one ends.',
  tag_rename_newer:
    'A newer rename changed the same tag again. Undo that rename first.',
  tags_unread:
    'The server still reads the tags of your notes. Try again in a moment.',
};

/** The sentence for a request of a rename that the server did not do. */
export function problemOf(error: unknown, started = false): string {
  const code = problemCode(error);
  return (
    renameProblemText(code, problemStatus(error), started) ??
    sentences[code ?? ''] ??
    problemMessage(error)
  );
}
