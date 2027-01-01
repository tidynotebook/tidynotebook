import { allowedMediaTypes, attachmentMediaTypeOf } from '@tidynotebook/core';
import {
  decodeTextFile,
  nameOfFile,
  sharedMarkdown,
  sharedName,
} from '../../lib/shared-text.ts';
import type { SharedItem } from '../../pwa/shared-items.ts';
import { isTextFile } from '../../pwa/text-files.ts';
import { fitsNote, type SharedNote } from './save-shared.ts';

/** What the page shows of an item, after its text files are read. */
export type SharedDraft = {
  readonly item: SharedItem;
  readonly first: SharedNote;
  /** The other text files. Each one becomes a note of its own. */
  readonly others: readonly SharedNote[];
  readonly images: readonly File[];
  /** Files that a note cannot hold. */
  readonly refused: readonly string[];
  /** Every file is refused and no words came, so there is nothing to save. */
  readonly isEmpty: boolean;
};

export async function draftOf(item: SharedItem): Promise<SharedDraft> {
  const images: File[] = [];
  const refused: string[] = [];
  const texts: SharedNote[] = [];
  for (const file of item.files) {
    if (isTextFile(file)) {
      const text = decodeTextFile(await file.arrayBuffer());
      if (fitsNote(text) && !text.includes('\0'))
        texts.push({ name: nameOfFile(file.name), text });
      else refused.push(file.name);
    } else if (
      attachmentMediaTypeOf(file.name) !== null ||
      allowedMediaTypes.some((type) => type === file.type)
    )
      images.push(file);
    else refused.push(file.name);
  }
  const words = { name: sharedName(item), text: sharedMarkdown(item) };
  const onlyFiles =
    words.text === '' && images.length === 0 && texts.length > 0;
  const notes = onlyFiles ? texts : [words, ...texts];
  const [sent = words, ...others] = notes.slice(item.saved);
  const { edit } = item;
  const first =
    edit?.saved === item.saved ? { name: edit.name, text: edit.text } : sent;
  // The images are in the first note.
  return {
    item,
    first,
    others,
    images: item.saved === 0 ? images : [],
    refused,
    isEmpty:
      refused.length > 0 &&
      images.length + texts.length === 0 &&
      words.text === '',
  };
}
