/**
 * A model of one device for the order tests of the sync engine.
 *
 * It adds to `FakeStore` the rules that decide whether two devices agree: the
 * accepted files, the document of each note, the parents of queued saves, and
 * what a refused save leaves behind. `packages/storage-browser` implements the
 * same rules with IndexedDB.
 */
import {
  rebasedPath,
  type AcceptedChangeset,
  type ChangesetInput,
  type PlacedPath,
  type RevisionInput,
} from '@tidynotebook/core';
import type { Draft, QueueEntry, RemoteChange } from '../src/local-port.ts';
import { supersededSaves } from '../src/parked.ts';
import { FakeStore } from './fake-store.ts';
import {
  bytesOfWords,
  isRename,
  never,
  wordsOfBytes,
  wordsOfText,
  type Words,
} from './model-server.ts';

/** One file of the server, as this device last read it. */
export type Mirror = {
  readonly head: string;
  readonly path: string;
  readonly deleted: boolean;
};

const union = (...sets: readonly Words[]): Words =>
  new Set(sets.flatMap((set) => [...set]));

export class ModelDevice extends FakeStore {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly mirror = new Map<string, Mirror>();
  /** The document of each note: the work of this device and of the feed. */
  readonly documents = new Map<string, Words>();
  /** The part of each document that the feed brought. */
  readonly #fed = new Map<string, Words>();
  /** The notes in Trash with words that no save holds. */
  readonly #waiting = new Set<string>();
  /** The notes that a full download left out, because they are in Trash. */
  readonly #unlisted = new Set<string>();
  /** The notes that a full download left out while a save of them waited. */
  readonly #leftOut = new Set<string>();
  /** The newest revision of this device, which the next save follows. */
  readonly #localHeads = new Map<string, string>();
  readonly #parents = new Map<string, readonly string[]>();
  /** The path of each waiting version that follows a placed one. */
  readonly #places = new Map<string, string>();
  /** Runs before and after each write of an answer, where the tab can close. */
  aroundAnswer: () => Promise<void> = () => Promise.resolve();
  #nextId = 0;

  constructor(name: string, accountId: string, workspaceId: string) {
    super();
    this.name = name;
    this.accountId = accountId;
    this.workspaceId = workspaceId;
  }

  newId(kind: string): string {
    this.#nextId += 1;
    return `${this.name}-${kind}-${String(this.#nextId)}`;
  }

  /** The notes that the person of this device can open. */
  openNotes(): readonly string[] {
    const local = [...this.drafts.values()].map(({ fileId }) => fileId);
    const served = [...this.mirror]
      .filter(([, file]) => !file.deleted)
      .map(([fileId]) => fileId);
    return [...new Set([...served, ...local])];
  }

  /** The draft of a note after the person typed one more word. */
  draftWith(fileId: string, word: string): Draft {
    const stored = this.drafts.get(`copy-${fileId}`);
    const text =
      stored?.text ?? [...(this.documents.get(fileId) ?? [])].join(' ');
    return {
      accountId: this.accountId,
      workspaceId: this.workspaceId,
      workingCopyId: `copy-${fileId}`,
      fileId,
      baseRevisionId: null,
      text: `${text} ${word}`,
      path: this.#pathOf(fileId),
      deleted: false,
      sequence: (stored?.sequence ?? 0) + 1,
    };
  }

  /** The name of a note on this device, also when it still waits. */
  #pathOf(fileId: string): string {
    const waiting = this.#waitingRevision(this.#localHeads.get(fileId));
    return (
      (waiting && this.#pathOfVersion(waiting)) ??
      this.mirror.get(fileId)?.path ??
      `${fileId}.md`
    );
  }

  #waitingRevision(id: string | undefined): RevisionInput | undefined {
    return [...this.entries.values()]
      .flatMap(({ input }) => input.revisions)
      .find((revision) => revision.id === id);
  }

  /** The person gives an open note another name. */
  rename(fileId: string, path: string): string {
    const draft = { ...this.draftWith(fileId, ''), path };
    const entry = this.#save(
      { ...draft, workingCopyId: `rename-${fileId}`, text: '' },
      null,
      'rename',
    );
    return entry.input.revisions[0]?.id ?? never();
  }

  override checkpoint(
    draft: Draft,
    message: string | null,
  ): Promise<QueueEntry | null> {
    const { fileId, deleted, workingCopyId } = draft;
    if (deleted || !this.trashedNotes().includes(fileId))
      return Promise.resolve(this.#save(draft, message, 'save'));
    // The editor wrote each word to the document before the note went away.
    this.drafts.delete(workingCopyId);
    this.documents.set(
      fileId,
      union(this.documents.get(fileId) ?? new Set(), wordsOfText(draft.text)),
    );
    this.#waiting.add(fileId);
    return Promise.resolve(null);
  }

  /** The notes in Trash whose words wait for a restore. */
  waitingNotes(): readonly string[] {
    const trashed = this.trashedNotes();
    return [...this.#waiting].filter((fileId) => trashed.includes(fileId));
  }

  /** The app saves the words of each note that came back from Trash. */
  saveWaitingWords(): void {
    const trashed = this.trashedNotes();
    for (const fileId of this.#waiting) {
      if (trashed.includes(fileId)) continue;
      const words = this.documents.get(fileId) ?? never();
      const draft = this.draftWith(fileId, '');
      this.#save(
        {
          ...draft,
          workingCopyId: `waiting-${fileId}`,
          text: [...words].join(' '),
        },
        null,
        'save',
      );
    }
  }

  override keepInTrash(
    _account: string,
    _workspace: string,
    fileIds: readonly string[],
    unknownDeletion: boolean,
  ): Promise<boolean> {
    const kept = fileIds.map((fileId) => {
      const file = this.mirror.get(fileId);
      const isKnown = file?.deleted === true;
      // The server refused the restore of the newest deletion known here.
      const isDeletedAgain =
        isKnown &&
        this.#waitsOf(fileId).some(({ input }) =>
          input.revisions.some(
            ({ restoredFrom }) => restoredFrom === file.head,
          ),
        );
      if (!isKnown && !unknownDeletion) return false;
      this.#takeToTrash(fileId);
      if (!isKnown || isDeletedAgain) this.#forgetUnlisted(fileId);
      return true;
    });
    return Promise.resolve(kept.every(Boolean));
  }

  /** The saves of one note that wait, the oldest first. */
  #waitsOf(fileId: string): readonly QueueEntry[] {
    return [...this.entries.values()].filter(
      ({ state, input }) =>
        state !== 'conflict' &&
        input.revisions.some((one) => one.fileId === fileId),
    );
  }

  /** A note with work that waits stays. The words of the others stay too. */
  #forgetUnlisted(fileId: string): void {
    if (this.#waitsOf(fileId).length > 0) return;
    this.mirror.delete(fileId);
    this.#leftOut.delete(fileId);
    this.acceptedHeads.delete(fileId);
    this.#localHeads.delete(fileId);
    this.#unlisted.add(fileId);
  }

  /**
   * The saves of a note in Trash leave the queue, and its words stay. A new
   * name still goes to the server.
   */
  #takeToTrash(fileId: string): void {
    for (const { input } of this.#waitsOf(fileId).toReversed()) {
      if (input.revisions.every(isRename)) continue;
      this.entries.delete(input.mutationId);
      this.order = this.order.filter((id) => id !== input.mutationId);
      if (input.revisions.some(({ deleted }) => !deleted))
        this.#waiting.add(fileId);
      for (const revision of input.revisions)
        this.#leaveRevision(input, revision);
    }
  }

  #save(
    draft: Draft,
    message: string | null,
    kind: 'save' | 'restore' | 'rename',
  ): QueueEntry {
    const { fileId } = draft;
    const fed = this.#fed.get(fileId) ?? new Set();
    const document = draft.deleted
      ? (this.documents.get(fileId) ?? new Set())
      : union(this.documents.get(fileId) ?? new Set(), wordsOfText(draft.text));
    this.documents.set(fileId, document);
    if (!draft.deleted && kind !== 'rename') this.#waiting.delete(fileId);
    this.drafts.delete(draft.workingCopyId);
    const head = this.mirror.get(fileId)?.head ?? null;
    const parent = this.#localHeads.get(fileId) ?? head;
    const path = kind === 'rename' ? draft.path : this.#pathOf(fileId);
    const before = this.#waitsOf(fileId).find(({ input }) =>
      input.revisions.some((revision) => revision.id === parent),
    );
    const id = this.newId('revision');
    const parents = parent === null ? [] : [parent];
    const entry: QueueEntry = {
      accountId: this.accountId,
      input: {
        workspaceId: this.workspaceId,
        mutationId: this.newId('mutation'),
        deviceId: this.name,
        expectedHeads: {
          [fileId]: before?.input.expectedHeads[fileId] ?? head,
        },
        revisions: [
          {
            id,
            fileId,
            parents,
            path,
            deleted: draft.deleted,
            content: {
              kind: 'markdown',
              document: {
                work:
                  draft.deleted || kind === 'rename'
                    ? { kind: 'none' }
                    : {
                        kind: 'update',
                        update: bytesOfWords(
                          new Set(
                            [...document].filter((word) => !fed.has(word)),
                          ),
                        ),
                      },
                epoch: 1,
                observed: bytesOfWords(document),
              },
            },
            clientTime: '2026-09-06T10:00:00.000Z',
            message,
            restoredFrom: kind === 'restore' ? parent : null,
          },
        ],
      },
      state: 'pending',
      digest: null,
      errorCode: null,
    };
    this.enqueue(entry);
    this.revisionTexts.set(id, [...document].join(' '));
    this.#parents.set(id, parents);
    this.#localHeads.set(fileId, id);
    return entry;
  }

  /** The notes that this device shows in Trash. */
  trashedNotes(): readonly string[] {
    return [...this.documents.keys()].filter((fileId) => {
      let newest = this.#waitingRevision(this.#localHeads.get(fileId));
      while (newest !== undefined && isRename(newest))
        newest = this.#waitingRevision(newest.parents[0]);
      return (
        newest?.deleted ??
        (this.#unlisted.has(fileId) ||
          this.mirror.get(fileId)?.deleted === true)
      );
    });
  }

  /**
   * The person restores a note of Trash, with the words of its document.
   * Answers `false` for a note that only the server can restore.
   */
  restore(fileId: string): boolean {
    if (this.#unlisted.has(fileId)) return false;
    const words = this.documents.get(fileId) ?? never();
    const draft = {
      ...this.draftWith(fileId, ''),
      workingCopyId: `restore-${fileId}`,
      text: [...words].join(' '),
    };
    this.#save(draft, null, 'restore');
    return true;
  }

  override async acknowledge(
    account: string,
    results: readonly AcceptedChangeset[],
  ): Promise<void> {
    await this.aroundAnswer();
    await super.acknowledge(account, results);
    await this.aroundAnswer();
  }

  protected override applyResult(result: AcceptedChangeset): void {
    const entry = this.entries.get(result.mutationId);
    if (entry === undefined) return;
    super.applyResult(result);
    const readTo = this.cursors.get(`${this.accountId}/${this.workspaceId}`);
    const isRead = Number(readTo ?? -1) >= Number(result.cursor);
    for (const revision of entry.input.revisions) {
      // The feed already brought this save and what came after it.
      const { fileId, id } = revision;
      const { path, deleted } =
        result.revisions.find((one) => one.revisionId === id) ?? never();
      if (!isRead || !this.mirror.has(fileId)) {
        this.mirror.set(fileId, { head: id, path, deleted });
        this.acceptedHeads.set(fileId, id);
        this.#unlisted.delete(fileId);
        if (!isRead) this.#leftOut.delete(fileId);
      }
      this.#settleLocalHead(fileId);
      if (this.#leftOut.has(fileId)) this.#forgetUnlisted(fileId);
      this.#placeFollowers(revision, path);
    }
    this.#dropSuperseded(entry.input);
  }

  override async applyRemoteChanges(
    account: string,
    workspace: string,
    changes: readonly RemoteChange[],
    nextCursor: string,
    fromCursor: string | null,
  ): Promise<boolean> {
    const written = await super.applyRemoteChanges(
      account,
      workspace,
      changes,
      nextCursor,
      fromCursor,
    );
    if (!written) return false;
    for (const { file } of changes) {
      if (file === null) continue;
      this.#receive(
        file.fileId,
        {
          head: file.revisionId,
          path: file.path,
          deleted: file.deleted,
        },
        wordsOfBytes(file.document?.bytes ?? new Uint8Array()),
      );
    }
    return true;
  }

  override async activateSnapshot(token: string): Promise<number> {
    const sentBack = await super.activateSnapshot(token);
    const items = [...(this.staged.get(token)?.items.values() ?? [])];
    const listed = new Set(items.map(({ fileId }) => fileId));
    const waiting = [...this.entries.values()].flatMap(({ input }) =>
      input.revisions.map(({ fileId }) => fileId),
    );
    for (const fileId of new Set([...this.mirror.keys(), ...waiting]))
      if (!listed.has(fileId)) {
        this.#leftOut.add(fileId);
        this.#forgetUnlisted(fileId);
      }
    for (const item of items)
      this.#receive(
        item.fileId,
        {
          head: item.revisionId,
          path: item.path,
          deleted: item.deleted,
        },
        wordsOfBytes(item.document ?? new Uint8Array()),
      );
    return sentBack;
  }

  override async markConflict(
    account: string,
    mutationId: string,
    details?: Parameters<FakeStore['markConflict']>[2],
  ): Promise<void> {
    await super.markConflict(account, mutationId, details);
    const parked = this.entries.get(mutationId);
    if (parked === undefined) return;
    for (const revision of parked.input.revisions)
      this.#leaveRevision(parked.input, revision);
    this.#dropSuperseded(parked.input);
  }

  override async discardQueueEntry(
    account: string,
    mutationId: string,
  ): Promise<void> {
    const entry = this.entries.get(mutationId);
    await super.discardQueueEntry(account, mutationId);
    for (const revision of entry?.input.revisions ?? [])
      this.#leaveRevision(entry?.input ?? never(), revision);
  }

  #receive(fileId: string, file: Mirror, words: Words): void {
    this.mirror.set(fileId, file);
    this.#unlisted.delete(fileId);
    this.#leftOut.delete(fileId);
    this.acceptedHeads.set(fileId, file.head);
    this.#fed.set(fileId, union(this.#fed.get(fileId) ?? new Set(), words));
    this.documents.set(
      fileId,
      union(this.documents.get(fileId) ?? new Set(), words),
    );
    const waits = this.#waitsOf(fileId);
    // A request can carry saves of other notes after its first save.
    const isDecidedByServer =
      [...this.entries.values()].some(({ state }) => state === 'sending') ||
      waits.some(({ input }) =>
        input.revisions.some(({ restoredFrom }) => restoredFrom !== null),
      );
    const isDeletion = waits.every(({ input }) =>
      input.revisions.every(({ deleted }) => deleted),
    );
    if (file.deleted && !isDecidedByServer && !isDeletion)
      this.#takeToTrash(fileId);
    this.#settleLocalHead(fileId);
  }

  /** With no queued save, the next save follows the accepted head. */
  #settleLocalHead(fileId: string): void {
    if (this.#waitsOf(fileId).length === 0) this.#localHeads.delete(fileId);
  }

  /** The saves after a refused one take the parent of the refused one. */
  #leaveRevision(
    { expectedHeads }: ChangesetInput,
    { fileId, id }: RevisionInput,
  ): void {
    const parents = this.#parents.get(id) ?? never();
    this.#editFirstChild(id, (input) => ({
      ...input,
      expectedHeads: { [fileId]: expectedHeads[fileId] ?? null },
      revisions: input.revisions.map((revision) => {
        this.#parents.set(revision.id, parents);
        const restoredFrom =
          revision.restoredFrom === id ? null : revision.restoredFrom;
        return { ...revision, parents, restoredFrom };
      }),
    }));
    if (this.#localHeads.get(fileId) === id) {
      const [parent] = parents;
      if (parent === undefined) this.#localHeads.delete(fileId);
      else this.#localHeads.set(fileId, parent);
    }
    this.#settleLocalHead(fileId);
  }

  /** The path of a waiting version here. Its request can hold an older one. */
  #pathOfVersion({ id, path }: RevisionInput): string {
    return this.#places.get(id) ?? path;
  }

  /**
   * The saves after an accepted one name it, and they take the folder and the
   * name that they did not change from the place that the server gave it.
   */
  #placeFollowers(accepted: RevisionInput, path: string): void {
    const placed = new Map<string, PlacedPath>([
      [
        accepted.id,
        { submitted: this.#pathOfVersion(accepted), accepted: path },
      ],
    ]);
    for (const [mutationId, entry] of this.entries) {
      if (entry.state === 'conflict') continue;
      const revisions = entry.input.revisions.map((revision) => {
        const parent = placed.get(revision.parents[0] ?? '');
        if (parent === undefined) return revision;
        const submitted = this.#pathOfVersion(revision);
        const next = rebasedPath(submitted, parent, 'note');
        placed.set(revision.id, { submitted, accepted: next });
        this.#places.set(revision.id, next);
        return { ...revision, path: next };
      });
      if (!revisions.some(({ id }) => placed.has(id))) continue;
      if (entry.state !== 'pending' || entry.digest !== null) continue;
      const expectedHeads = { [accepted.fileId]: accepted.id };
      const input = { ...entry.input, expectedHeads, revisions };
      this.entries.set(mutationId, { ...entry, input });
    }
  }

  #editFirstChild(
    parent: string,
    edit: (input: ChangesetInput) => ChangesetInput,
  ): void {
    for (const [mutationId, entry] of this.entries) {
      if (entry.state !== 'pending' || entry.digest !== null) continue;
      if (!entry.input.revisions.some((one) => one.parents.includes(parent)))
        continue;
      this.entries.set(mutationId, { ...entry, input: edit(entry.input) });
      return;
    }
  }

  #dropSuperseded(later: ChangesetInput): void {
    const superseded = new Set(
      supersededSaves(later, [...this.entries.values()], (held, earlier) => {
        const words = wordsOfBytes(held.state);
        return [...wordsOfBytes(earlier.state)].every((word) =>
          words.has(word),
        );
      }),
    );
    for (const mutationId of superseded) this.entries.delete(mutationId);
    this.order = this.order.filter((id) => !superseded.has(id));
    this.recovery = this.recovery.filter(
      ({ mutationId }) => mutationId === null || !superseded.has(mutationId),
    );
  }

  /** The words of the saves that no accepted save holds. */
  keptWords(): Words {
    return union(...this.recovery.map(({ text }) => wordsOfText(text)));
  }
}
