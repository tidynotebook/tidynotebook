/**
 * What the note screen does with one activated Markdown link.
 *
 * The editor reports the raw destination that the author wrote. This module
 * turns that text into one decision and nothing else: it opens no window, it
 * navigates nowhere, and it reads no storage. The note screen performs the
 * decision, so the rule stays testable without a browser.
 *
 * The shared Markdown policy checks external schemes and internal targets.
 */

import type { LinkTarget } from '@tidynotebook/editor';
import { classifyUrl, wikiLinkResolver } from '@tidynotebook/markdown';

/** The one action that an activated link destination asks for. */
export type LinkAction =
  /** Open the note with this identifier. */
  | { readonly kind: 'note-id'; readonly fileId: string }
  /** Open the note at this resolved workspace path. */
  | { readonly kind: 'note-path'; readonly path: string }
  /** Open this address in a new tab. */
  | { readonly kind: 'external'; readonly url: string }
  /** Do nothing: the destination names no reachable target. */
  | { readonly kind: 'none' };

const noAction: LinkAction = { kind: 'none' };

/**
 * Decides what one activated link destination asks the application to do.
 *
 * `/notes/<id>` opens that note. An allowed absolute address opens in a new
 * tab. A relative destination names another note by its name, with the `.md`
 * storage suffix removed. Everything else asks for nothing.
 */
export function resolveLinkAction(
  destination: string,
  sourcePath = '',
): LinkAction {
  const target = classifyUrl(destination, sourcePath);
  if (target.kind === 'note') return { kind: 'note-id', fileId: target.id };
  if (target.kind === 'external') return { kind: 'external', url: target.href };
  if (target.kind === 'relative' && target.path.endsWith('.md'))
    return { kind: 'note-path', path: target.path };
  return noAction;
}

type NamedNote = { readonly fileId: string; readonly path: string };

function noteActionOf({ kind, target }: LinkTarget, sourcePath: string) {
  if (kind === 'wiki') return { kind } as const;
  const action = resolveLinkAction(target, sourcePath);
  return action.kind === 'external' || action.kind === 'none' ? null : action;
}

/** Whether a link names a note, which can also be one that does not exist. */
export function namesNote(target: LinkTarget, sourcePath: string): boolean {
  return noteActionOf(target, sourcePath) !== null;
}

/**
 * The note of a list that a link names, or `null` for a link that names no
 * note. A name that no note has is `missing`. An identifier that the list does
 * not hold is `unlisted`: the note can be in the trash or in another workspace.
 */
export function linkedNote<Note extends NamedNote>(
  link: LinkTarget,
  sourcePath: string,
  notes: readonly Note[],
): Note | 'missing' | 'unlisted' | null {
  const action = noteActionOf(link, sourcePath);
  if (action === null) return null;
  if (action.kind === 'note-id')
    return notes.find((note) => note.fileId === action.fileId) ?? 'unlisted';
  const path =
    action.kind === 'wiki'
      ? wikiLinkResolver(notes.map((note) => note.path))(
          link.target,
          sourcePath,
        )
      : action.path;
  return notes.find((note) => note.path === path) ?? 'missing';
}

/** The copy shown when a written note name matches no note. */
export const missingNoteNotice = 'No note has that name yet.';

/** The copy of a preview whose link holds an identifier outside the list. */
export const unlistedNoteNotice =
  'This note is not in the list. Open the link to see more.';

/** The message for an address that the shared policy refuses. */
export const blockedLinkNotice =
  'This link is blocked because its address is unsafe or invalid.';
