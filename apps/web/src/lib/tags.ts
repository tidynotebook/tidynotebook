/**
 * The addresses of the tags, and the parts of a tag page.
 *
 * The tag stands after the `#` of the address. A browser never sends that
 * part, so the name of a tag stays out of the requests and the logs of the
 * server.
 */
import type { TagNotes } from '@tidynotebook/sync';
import { tagsAddress } from './tags-title.ts';

/** The address of the notes with one tag, from the key of the tag. */
export function tagAddress(workspaceId: string, key: string): string {
  const name = key.split('/').map(encodeURIComponent).join('/');
  return `${tagsAddress(workspaceId)}#${name}`;
}

/** The text that the `#` part of an address names, or `null` for none. */
export function tagTextOfHash(hash: string): string | null {
  const text = hash.replace(/^#/, '');
  if (text === '') return null;
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The key of the tag above a tag, or `null` for a tag at the top. */
export function tagAbove(key: string): string | null {
  const cut = key.lastIndexOf('/');
  return cut === -1 ? null : key.slice(0, cut);
}

/** The tags one level below a tag. */
export function tagsBelow(
  tags: readonly TagNotes[],
  key: string,
): readonly TagNotes[] {
  return tags.filter((tag) => tagAbove(tag.key) === key);
}

export function noteCount(count: number): string {
  return count === 1 ? '1 note' : `${count.toLocaleString('en')} notes`;
}

/** How many notes have no text on this device, so their tags are not known. */
export function missingNotes(
  notes: readonly { readonly fileId: string }[],
  holds: { readonly has: (fileId: string) => boolean },
): number {
  return notes.filter((note) => !holds.has(note.fileId)).length;
}

/** The workspace has no tag, which is not known while a note is missing. */
export function hasNoTags(tags: number, missing: number): boolean {
  return tags === 0 && missing === 0;
}

/** What a person reads when this device holds no text of some notes. */
export function missingNotesText(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? '1 note is not on this device yet, so its tags do not show here.'
    : `${count.toLocaleString('en')} notes are not on this device yet, so their tags do not show here.`;
}
