/**
 * Keeps the one character that a save wrote into a slot.
 *
 * Two devices that replace one character before either sees the other each
 * insert a character, and the document keeps both. A slot is a range of text
 * that must hold one character, such as the state of a task box. The caller
 * finds the slots, because only it knows the grammar of the text. This module
 * knows which character of a slot the last save wrote, because only the
 * document knows the identity of each character.
 */
import * as Y from 'yjs';

/** A range of text, as offsets in UTF-16 code units, `to` excluded. */
export type TextSlot = {
  readonly from: number;
  readonly to: number;
};

/** Who wrote one visible character, and whether the save wrote it. */
type Author = { readonly client: number; readonly written: boolean };

/**
 * The author of each visible character of a text, in text order.
 *
 * Index `n` is the character at offset `n`. A Yjs string item holds a run of
 * characters of one client with consecutive clocks.
 */
function authors(
  text: Y.Text,
  before: ReadonlyMap<number, number>,
): readonly Author[] {
  const found: Author[] = [];
  for (let item = text._start; item !== null; item = item.right) {
    if (item.deleted || !item.countable) continue;
    if (!(item.content instanceof Y.ContentString)) continue;
    for (let offset = 0; offset < item.length; offset += 1)
      found.push({
        client: item.id.client,
        written: item.id.clock + offset >= (before.get(item.id.client) ?? 0),
      });
  }
  return found;
}

/**
 * Leaves one character in each slot that two editors wrote into.
 *
 * `before` is the state of the document before the save, and `text` holds the
 * save. A slot changes only when the save wrote a character into it and its
 * characters come from more than one editor, which is how two replacements
 * that crossed look, whether they met on the server or on the device before it
 * saved. The last character that the save wrote stays, and every other
 * character of the slot is deleted. A slot that one editor wrote alone stays
 * as the person wrote it. The deletions are the only work, so they merge with
 * any later work, and a repeat of them changes nothing.
 */
export function keepWrittenCharacter(
  text: Y.Text,
  before: ReadonlyMap<number, number>,
  slots: readonly TextSlot[],
): void {
  if (slots.length === 0) return;
  const found = authors(text, before);
  const removed: TextSlot[] = [];
  for (const { from, to } of slots) {
    const slot = found.slice(from, to);
    const last = slot.findLastIndex(({ written }) => written);
    if (last === -1 || new Set(slot.map(({ client }) => client)).size < 2)
      continue;
    const kept = from + last;
    removed.push({ from, to: kept }, { from: kept + 1, to });
  }
  // From the end of the text, so every offset still names its character.
  removed.sort((one, other) => other.from - one.from);
  text.doc?.transact(() => {
    for (const { from, to } of removed)
      if (to > from) text.delete(from, to - from);
  });
}
