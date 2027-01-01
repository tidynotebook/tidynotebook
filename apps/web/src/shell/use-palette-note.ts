/** The steps of the palette that act on one note of its list. */
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { LocalStore } from '@tidynotebook/sync';
import {
  applyMoves,
  type ChosenMoves,
} from '../features/folders/apply-moves.ts';
import { presentPath } from '../lib/folder-moves.ts';
import { copyNoteLink, noteAddress } from '../lib/copy-link.ts';
import {
  paletteNoteLabel,
  resultCount,
  type NoteMatch,
  type PaletteAction,
} from '../lib/palette-items.ts';
import {
  paletteNoteActions,
  type PaletteNoteAction,
} from '../lib/palette-note-actions.ts';
import { renamePlan } from '../lib/tree-rename.ts';
import { openToWrite } from '../lib/open-to-write.ts';
import { copyText } from '../platform.ts';
import { useFiles } from './files-context.ts';
import type { PaletteFrame } from './palette-actions.ts';

type NotePlace = Pick<NoteMatch, 'fileId' | 'path'>;

type NoteStep = {
  readonly kind: 'actions' | 'rename';
  readonly note: NotePlace;
};

/** What the palette lists and says while it acts on a note. */
export type PaletteNoteStep = {
  /** The name of the step, which is the name of the list. */
  readonly label: string;
  readonly placeholder: string;
  /** What Enter does with a row of this step. */
  readonly verb: string;
  readonly noMatch: string;
  /** The rows of the step for the text of the field. */
  readonly actions: (typed: string) => readonly PaletteAction[];
  /** True when the text of the field is a name and filters no row. */
  readonly names: boolean;
};

/** What a screen reader announces when a step on a note opens. */
export function noteStepAnnouncement(
  step: PaletteNoteStep | null,
  rows: number,
): string {
  if (step === null) return '';
  return step.names ? step.label : `${step.placeholder}. ${resultCount(rows)}.`;
}

/** Writes the new name of a note. Gives back why it stopped, or `null`. */
async function writeName(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  { moves }: Pick<ChosenMoves, 'moves'>,
): Promise<string | null> {
  if (store === null || accountId === null)
    return 'Local storage is unavailable, so the name did not change.';
  const chosen = { moves, folders: [], emptyFolders: [] };
  return (await applyMoves(store, accountId, workspaceId, chosen)).problem;
}

export function usePaletteNote({
  store,
  accountId,
  frame,
  closeThen,
  onClose,
  setQuery,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly frame: PaletteFrame;
  readonly closeThen: (work: () => void) => void;
  readonly onClose: () => void;
  readonly setQuery: (query: string) => void;
}) {
  const navigate = useNavigate();
  const files = useFiles();
  const { workspaceId, readOnly, commands } = frame;
  const [step, setStep] = useState<NoteStep | null>(null);
  const [message, setMessage] = useState('');
  /** The person read where the note is now, so the next try starts there. */
  const toldPlace = useRef(false);

  const show = (next: NoteStep | null, query: string): void => {
    setStep(next);
    setMessage('');
    toldPlace.current = false;
    setQuery(query);
  };
  const open = ({ fileId }: NotePlace): void =>
    closeThen(
      () =>
        void navigate(`/w/${workspaceId}/notes/${fileId}`, {
          state: openToWrite,
        }),
    );
  const openTab = ({ fileId }: NotePlace): void => {
    window.open(
      `/w/${workspaceId}/notes/${fileId}`,
      '_blank',
      'noopener,noreferrer',
    );
    onClose();
  };

  /** The place of the note now: another device can move it at any time. */
  const placeOf = (note: NotePlace): NotePlace => ({
    fileId: note.fileId,
    path: presentPath(files.notes, note),
  });

  async function rename(note: NotePlace, typed: string): Promise<void> {
    const plan = renamePlan(
      { kind: 'note', ...(toldPlace.current ? placeOf(note) : note) },
      typed,
      files,
      [],
    );
    if (plan.kind === 'refused') {
      setMessage(plan.problem);
      return;
    }
    if (plan.kind === 'rename') {
      const problem = await writeName(store, accountId, workspaceId, plan);
      if (problem !== null) {
        toldPlace.current = true;
        setMessage(problem);
        return;
      }
    }
    onClose();
  }

  function run(action: PaletteNoteAction, note: NotePlace): void {
    const { fileId, path } = placeOf(note);
    const address = `/w/${workspaceId}/notes/${fileId}`;
    switch (action) {
      case 'open':
        open(note);
        return;
      case 'open-tab':
        openTab(note);
        return;
      case 'history':
        closeThen(() => void navigate(`${address}/history`));
        return;
      case 'move':
        closeThen(() =>
          commands.current.moveNote({ kind: 'note', fileId, path }),
        );
        return;
      case 'rename':
        show(
          { kind: 'rename', note: { fileId, path } },
          paletteNoteLabel(path).name,
        );
        return;
      case 'copy-link':
        void copyNoteLink(
          noteAddress(globalThis.location.origin, workspaceId, fileId),
          copyText,
        ).then(setMessage);
    }
  }

  const view = ((): PaletteNoteStep | null => {
    if (step === null) return null;
    const { name } = paletteNoteLabel(placeOf(step.note).path);
    if (step.kind === 'actions') {
      const actions = paletteNoteActions(readOnly, (id) => run(id, step.note));
      return {
        label: name,
        placeholder: `Actions for ${name}`,
        verb: 'Run',
        noMatch: 'No actions match.',
        actions: () => actions,
        names: false,
      };
    }
    return {
      label: `Rename ${name}`,
      placeholder: `New name for ${name}`,
      verb: 'Rename',
      noMatch: 'Type a name.',
      actions: (typed) =>
        typed.trim() === ''
          ? []
          : [
              {
                id: 'rename-to',
                label: `Rename to ${typed.trim()}`,
                icon: 'rename',
                run: () => void rename(step.note, typed),
              },
            ],
      names: true,
    };
  })();
  return {
    step: view,
    message,
    open,
    openTab,
    clearMessage: () => setMessage(''),
    list: (note: NotePlace) => show({ kind: 'actions', note }, ''),
    /** Goes back one step: from a new name to the actions, then to the notes. */
    back: () =>
      show(
        step?.kind === 'rename' ? { kind: 'actions', note: step.note } : null,
        '',
      ),
  };
}
