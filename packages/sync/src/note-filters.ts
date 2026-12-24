/** Whether a note of the search index passes the filters of a query. */
import { inFolder, wordsOf, type NoteFilter } from '@tidynotebook/core';
import {
  tagKey,
  tagWithin,
  type NoteContents,
  type Tag,
} from '@tidynotebook/markdown';

/** One note as the filters read it. */
export type FilteredNote = {
  readonly foldedPath: string;
  readonly body: {
    readonly folded: string;
    readonly tags: readonly Tag[];
    readonly contents: NoteContents;
  } | null;
};

export const noContents: NoteContents = {
  openTask: false,
  doneTask: false,
  link: false,
  image: false,
};

const wordCharacter = /[\p{L}\p{N}\p{M}]/u;

/** Whether a text holds a word that is no part of a longer word. */
function holdsWord(text: string, word: string): boolean {
  if (wordsOf(word).some(({ unspaced }) => unspaced))
    return text.includes(word);
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1))
    if (
      !wordCharacter.test(text.charAt(at - 1)) &&
      !wordCharacter.test(text.charAt(at + word.length))
    )
      return true;
  return false;
}

/** Whether a filter holds for a note, or `null` when the device cannot say. */
type Test = (note: FilteredNote, changedAt: number | null) => boolean | null;

function testOf(filter: NoteFilter): Test {
  if (filter.kind === 'in')
    return ({ foldedPath }) => inFolder(foldedPath, filter.folder);
  if (filter.kind === 'changed')
    return (_, changedAt) =>
      changedAt === null
        ? null
        : changedAt >= filter.from && changedAt < filter.to;
  if (filter.kind === 'text') {
    const holds = filter.phrase
      ? (text: string) => text.includes(filter.text)
      : (text: string) => holdsWord(text, filter.text);
    return ({ foldedPath, body }) =>
      holds(foldedPath) || (body === null ? null : holds(body.folded));
  }
  if (filter.kind === 'tag') {
    const wanted = tagKey(filter.name);
    return ({ body }) =>
      body === null
        ? null
        : body.tags.some(({ key }) => tagWithin(key, wanted));
  }
  if (filter.kind === 'is')
    return ({ body }) => {
      if (body === null) return null;
      const { openTask, doneTask } = body.contents;
      return filter.state === 'todo' ? openTask : doneTask && !openTask;
    };
  const { content } = filter;
  return ({ body }) => {
    if (body === null) return null;
    if (content === 'tag') return body.tags.length > 0;
    if (content === 'task')
      return body.contents.openTask || body.contents.doneTask;
    return body.contents[content];
  };
}

/** The one test of all the filters. A note that is not read yet fails. */
export function filterTest(
  filters: readonly NoteFilter[],
): (note: FilteredNote, changedAt: number | null) => boolean {
  const tests = filters.map((filter) => ({
    test: testOf(filter),
    wanted: !filter.not,
  }));
  return (note, changedAt) =>
    tests.every(({ test, wanted }) => test(note, changedAt) === wanted);
}
