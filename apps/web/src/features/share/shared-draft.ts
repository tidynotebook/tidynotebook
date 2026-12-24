import { allowedMediaTypes, attachmentMediaTypeOf } from '@tidynotebook/core';
import {
  decodeTextFile,
  nameOfFile,
  sharedMarkdown,
  sharedName,
} from '../../lib/shared-text.ts';
import type { SharedItem } from '../../pwa/shared-items.ts';
import { isTextFile } from '../../pwa/text-files.ts';
import type { SharedNote } from './save-shared.ts';

/** What the page shows of an item, after its text files are read. */
export type SharedDraft = {
  readonly item: SharedItem;
  readonly first: SharedNote;
  /** The other text files. Each one becomes a note of its own. */
  readonly others: readonly SharedNote[];
  readonly images: readonly File[];
  /** Files that a note cannot hold. */
  readonly refused: readonly string[];
};

export async function draftOf(item: SharedItem): Promise<SharedDraft> {
  const images: File[] = [];
  const refused: string[] = [];
  const texts: SharedNote[] = [];
  for (const file of item.files) {
    if (isTextFile(file))
      texts.push({
        name: nameOfFile(file.name),
        text: decodeTextFile(await file.arrayBuffer()),
      });
    else if (
      attachmentMediaTypeOf(file.name) !== null ||
      allowedMediaTypes.some((type) => type === file.type)
    )
      images.push(file);
    else refused.push(file.name);
  }
  const words = { name: sharedName(item), text: sharedMarkdown(item) };
  const fromFile = words.text === '' && images.length === 0 ? texts[0] : null;
  return {
    item,
    first: fromFile ?? words,
    others: fromFile ? texts.slice(1) : texts,
    images,
    refused,
  };
}
