/**
 * A model of the workspace server for the order tests of the sync engine.
 *
 * The document of a note is a set of words, and the merge of two documents is
 * their union. That is enough to show a lost, a repeated or a misplaced
 * change, and it needs no document package. The answers follow the rules of
 * `commitChangeset` in `packages/core/src/files/commit.ts`.
 */
import {
  syncProtocolVersion,
  type AcceptedChangeset,
  type AcceptedRevision,
  type ChangesetInput,
  type RevisionInput,
} from '@tidynotebook/core';
import { base64 } from '../src/bytes.ts';
import type { EngineOperations } from '../src/engine.ts';
import type { RemoteChange, SnapshotFile } from '../src/local-port.ts';
import type { CommitResult, Problem } from '../src/queue.ts';
import type { RevisionData } from '../src/snapshot.ts';
import { seededRandom, type Random } from './random.ts';

export type Words = ReadonlySet<string>;

/** The words of one document, as the bytes that travel. */
export function bytesOfWords(words: Words): Uint8Array {
  return new TextEncoder().encode([...words].sort().join(' '));
}

/** The words of the bytes of one document or of one update. */
export function wordsOfBytes(bytes: Uint8Array): Words {
  return wordsOfText(new TextDecoder().decode(bytes));
}

export function wordsOfText(text: string): Words {
  return new Set(text.split(' ').filter((word) => word !== ''));
}

type ServerFile = {
  readonly fileId: string;
  readonly head: string;
  readonly path: string;
  readonly deleted: boolean;
  readonly words: Words;
};

/** A request that fails in transport, with or without an effect. */
type Fault =
  'none' | 'lost-request' | 'lost-answer' | 'unavailable' | 'broken' | 'late';

const problem = (
  status: number,
  code: string,
  fileIds: readonly string[] = [],
): { readonly ok: false; readonly problem: Problem } => ({
  ok: false,
  problem: { status, code, fileIds },
});

/** The path of a save: the folder and the name that it did not change follow the server. */
function rebasedPath(
  path: string,
  seen: {
    readonly submitted?: string | undefined;
    readonly accepted?: string | undefined;
  },
): string {
  const { submitted, accepted } = seen;
  if (submitted === undefined || accepted === undefined) return path;
  const folder = (value: string) => value.slice(0, value.lastIndexOf('/') + 1);
  const name = (value: string) => value.slice(value.lastIndexOf('/') + 1);
  return (
    folder(folder(path) === folder(submitted) ? accepted : path) +
    name(name(path) === name(submitted) ? accepted : path)
  );
}

/** The bytes of one request body, which its digest stands for. */
function digestOf(input: ChangesetInput): string {
  return JSON.stringify(input, (_key, value: unknown) =>
    value instanceof Uint8Array ? base64(value) : value,
  );
}

export class ModelServer {
  readonly files = new Map<string, ServerFile>();
  /** Each name that a note had, by file. */
  readonly #names = new Map<string, Set<string>>();
  /** The notes that went back to a name that they had before. */
  readonly renamedBack: string[] = [];
  /** Every word that a committed save carried, by file. */
  readonly accepted = new Map<string, Set<string>>();
  readonly #revisions = new Map<string, ServerFile>();
  /** The answer to each saved revision, with the cursor of its commit. */
  readonly #saves = new Map<
    string,
    { readonly cursor: string; readonly revision: AcceptedRevision }
  >();
  readonly #receipts = new Map<
    string,
    { readonly digest: string; readonly outcome: AcceptedChangeset }
  >();
  readonly #feed: RemoteChange[] = [];
  readonly #snapshots = new Map<
    string,
    { readonly cursor: string; readonly files: readonly ServerFile[] }
  >();
  /** Whether requests can fail. The end of a case turns the faults off. */
  faults = true;
  /** Each step of a case gives its own, so a shorter case stays the same. */
  random: Random = seededRandom(0);

  #commit(accountId: string, input: ChangesetInput): CommitResult {
    const digest = digestOf(input);
    const fileIds = [...new Set(input.revisions.map(({ fileId }) => fileId))];
    const receipt = this.#receipts.get(input.mutationId);
    if (receipt !== undefined)
      return receipt.digest === digest
        ? { ok: true, value: receipt.outcome }
        : problem(409, 'mutation_reused', fileIds);
    if (this.faults && this.random.chance(0.05))
      return problem(413, 'managed_quota_exceeded', fileIds);
    const { saved, added, expectedHeads } = this.#separateSaved(input);
    const changed = fileIds.filter((fileId) => {
      if (!added.some((revision) => revision.fileId === fileId)) return false;
      const head = this.files.get(fileId)?.head ?? null;
      const expected = expectedHeads[fileId] ?? null;
      return head !== expected && (head === null || expected === null);
    });
    if (changed.length > 0) return problem(412, 'stale_head', changed);

    const cursor =
      added.length === 0
        ? String(Math.max(...[...saved.values()].map((save) => +save.cursor)))
        : String(this.#feed.length + 1);
    const working = new Map<string, ServerFile>();
    const placed = new Map<string, { submitted?: string; accepted?: string }>();
    const stored: ServerFile[] = [];
    const superseded: AcceptedChangeset['superseded'][number][] = [];
    const written = new Map<string, AcceptedRevision>();
    for (const revision of added) {
      const { fileId } = revision;
      const before = working.get(fileId) ?? this.files.get(fileId);
      const refused = this.#refusal(input, revision, before);
      if (refused !== null) return problem(422, refused, [fileId]);
      const passed =
        !working.has(fileId) && before?.head !== expectedHeads[fileId]
          ? before?.head
          : undefined;
      if (passed !== undefined)
        superseded.push({
          fileId,
          previousHeadRevisionId: passed,
          acceptedRevisionId: revision.id,
        });
      const held = before?.words ?? new Set<string>();
      const words = new Set([...held, ...updateOf(revision)]);
      const seen = placed.get(fileId) ?? {
        submitted: this.#revisions.get(expectedHeads[fileId] ?? '')?.path,
        accepted: before?.path,
      };
      // A save that only carries an older folder or name keeps the newer one.
      const path = rebasedPath(revision.path, seen);
      placed.set(fileId, { submitted: revision.path, accepted: path });
      const next: ServerFile = {
        fileId,
        head: revision.id,
        path,
        // Only a restore brings a note back from Trash, while the deletion that
        // it names is the head.
        deleted:
          revision.deleted ||
          (before?.deleted === true && revision.restoredFrom !== before.head),
        words,
      };
      working.set(fileId, next);
      stored.push(next);
      written.set(revision.id, {
        revisionId: revision.id,
        fileId,
        parents: passed === undefined ? revision.parents : [passed],
        path,
        deleted: next.deleted,
        digest: revision.id,
        size: 0,
        actorAccountId: accountId,
        serverTime: revision.clientTime,
        message: revision.message,
        epoch: 1,
        acceptedState: null,
        merged: false,
      });
    }
    for (const [index, revision] of added.entries()) {
      const file = stored[index] ?? never();
      const update = updateOf(revision);
      const known = this.accepted.get(revision.fileId) ?? new Set<string>();
      for (const word of update) known.add(word);
      this.accepted.set(revision.fileId, known);
      this.#write(file, update);
    }
    const outcome: AcceptedChangeset = {
      mutationId: input.mutationId,
      revisionIds: input.revisions.map(({ id }) => id),
      cursor,
      revisions: input.revisions.map(
        ({ id }) => saved.get(id)?.revision ?? written.get(id) ?? never(),
      ),
      superseded,
    };
    for (const [id, revision] of written)
      this.#saves.set(id, { cursor, revision });
    if (added.length > 0)
      this.#receipts.set(input.mutationId, { digest, outcome });
    return { ok: true, value: outcome };
  }

  #write(file: ServerFile, added: Words): void {
    // A full download leaves out a note in Trash, so a note that comes back
    // brings all its words.
    const isBack =
      this.files.get(file.fileId)?.deleted === true && !file.deleted;
    const update = isBack ? file.words : added;
    const names = this.#names.get(file.fileId) ?? new Set<string>();
    if (this.files.get(file.fileId)?.path !== file.path && names.has(file.path))
      this.renamedBack.push(file.fileId);
    this.#names.set(file.fileId, names.add(file.path));
    this.#revisions.set(file.head, file);
    this.files.set(file.fileId, file);
    this.#feed.push({
      file: {
        fileId: file.fileId,
        revisionId: file.head,
        path: file.path,
        fileKind: 'note',
        deleted: file.deleted,
        digest: file.head,
        document: { kind: 'update', bytes: bytesOfWords(update), epoch: 1 },
        text: null,
      },
      purgedFileId: null,
      cursor: String(this.#feed.length + 1),
    });
  }

  /** A person restores a note that the device does not list. */
  restore(fileId: string, revisionId: string): void {
    const file = this.files.get(fileId);
    if (file?.deleted === true)
      this.#write({ ...file, head: revisionId, deleted: false }, new Set());
  }

  has(revisionId: string): boolean {
    return this.#revisions.has(revisionId);
  }

  /** The saves that the server already holds, and the rest of the request. */
  #separateSaved(input: ChangesetInput) {
    const saved = new Map<
      string,
      { readonly cursor: string; readonly revision: AcceptedRevision }
    >();
    const added: RevisionInput[] = [];
    const expectedHeads = { ...input.expectedHeads };
    for (const revision of input.revisions) {
      const { fileId, id } = revision;
      const save = this.#saves.get(id);
      const words = this.files.get(fileId)?.words;
      if (
        save === undefined ||
        added.some((earlier) => earlier.fileId === fileId) ||
        save.revision.fileId !== fileId ||
        save.revision.path !== revision.path ||
        save.revision.deleted !== revision.deleted ||
        save.revision.parents.join() !== revision.parents.join() ||
        ![...updateOf(revision)].every((word) => words?.has(word))
      ) {
        added.push(revision);
        continue;
      }
      saved.set(id, save);
      expectedHeads[fileId] = id;
    }
    return { saved, added, expectedHeads };
  }

  #refusal(
    input: ChangesetInput,
    revision: RevisionInput,
    before: ServerFile | undefined,
  ): string | null {
    const known = (id: string): boolean =>
      this.#revisions.has(id) || input.revisions.some((one) => one.id === id);
    if (this.#revisions.has(revision.id)) return 'invalid_graph';
    if (!revision.parents.every(known)) return 'invalid_graph';
    if (revision.parents.length === 0 && before !== undefined)
      return 'invalid_graph';
    if (
      before?.deleted === true &&
      !revision.deleted &&
      revision.restoredFrom !== before.head &&
      [...updateOf(revision)].some((word) => !before.words.has(word))
    )
      return 'in_trash';
    if (revision.content.kind !== 'markdown' || !revision.deleted) return null;
    const observed = wordsOfBytes(
      revision.content.document.observed ?? new Uint8Array(),
    );
    return [...(before?.words ?? [])].every((word) => observed.has(word))
      ? null
      : 'unseen_work';
  }

  /**
   * The network of one device. `between` runs while a request travels, where
   * the person of the device or another device can act.
   */
  operations(
    accountId: string,
    device: {
      readonly offline: () => boolean;
      readonly between: () => Promise<void>;
      readonly sent: (request: Promise<unknown>) => void;
    },
  ): EngineOperations {
    let fault: Fault = 'none';
    let repeats = 0;
    /** The requests that the server still works on after it gave no answer. */
    let late: { run: () => unknown; after: number }[] = [];
    const travel = async <T>(
      run: () => T,
    ): Promise<T | ReturnType<typeof problem>> => {
      if (repeats > 0) repeats -= 1;
      else if (this.faults && this.random.chance(0.12)) {
        fault = this.random.pick([
          'lost-request',
          'lost-answer',
          'unavailable',
          'broken',
          'late',
        ]);
        repeats = this.random.below(6);
      } else fault = 'none';
      const now = this.faults ? fault : 'none';
      for (const work of late) work.after -= 1;
      for (const work of late) if (work.after < 0) work.run();
      late = late.filter((work) => work.after >= 0);
      if (device.offline() || now === 'lost-request')
        throw new Error('The request was lost.');
      if (now === 'unavailable') return problem(503, 'unavailable');
      if (now === 'late') {
        late.push({ run, after: this.random.below(6) });
        return problem(504, 'unexpected_response');
      }
      if (now === 'broken') return problem(500, 'internal_error');
      await device.between();
      const value = run();
      await device.between();
      if (now === 'lost-answer') throw new Error('The answer was lost.');
      return value;
    };
    const answer = <T>(run: () => T): ReturnType<typeof travel<T>> => {
      const request = travel(run);
      device.sent(request);
      return request;
    };
    const expired = (): boolean => this.faults && this.random.chance(0.06);
    return {
      prepareCommit: (input) => Promise.resolve(digestOf(input)),
      commit: (input) => answer(() => this.#commit(accountId, input)),
      mutationReceipt: (mutationId, digest) =>
        answer(() => {
          const receipt = this.#receipts.get(mutationId);
          const accepted = receipt?.digest === digest ? receipt.outcome : null;
          return {
            ok: true as const,
            value: {
              status: accepted
                ? ('accepted' as const)
                : receipt
                  ? ('other_request' as const)
                  : ('absent' as const),
              accepted,
            },
          };
        }),
      verifySession: () =>
        answer(() =>
          expired()
            ? problem(401, 'unauthenticated')
            : { ok: true as const, value: { accountId } },
        ),
      syncProtocol: () =>
        answer(() => ({
          ok: true as const,
          value: {
            versions: [syncProtocolVersion],
            snapshotRevisionBatches: this.random.chance(0.5),
            cursorMarks: true,
            versionChecks: true,
          },
        })),
      start: () =>
        answer(() => {
          const token = `token-${String(this.#snapshots.size)}`;
          const cursor = String(this.#feed.length);
          const files = [...this.files.values()].filter(
            ({ deleted }) => !deleted,
          );
          this.#snapshots.set(token, { cursor, files });
          return {
            ok: true as const,
            value: {
              token,
              cursor,
              itemCount: files.length,
              mark: markAt(cursor),
            },
          };
        }),
      page: (token, position) =>
        answer(() => {
          const snapshot = this.#snapshots.get(token);
          if (snapshot === undefined || expired())
            return problem(410, 'snapshot_expired');
          const end = position + 1 + this.random.below(3);
          return {
            ok: true as const,
            value: {
              token,
              cursor: snapshot.cursor,
              items: snapshot.files.slice(position, end).map(toSnapshotFile),
              nextPosition: end < snapshot.files.length ? end : null,
            },
          };
        }),
      revision: (revisionId) =>
        answer(() => ({
          ok: true as const,
          value: this.#revisionData(revisionId),
        })),
      revisionBatch: (revisionIds) =>
        answer(() => ({
          ok: true as const,
          value: revisionIds
            .slice(0, 1 + this.random.below(revisionIds.length))
            .map((revisionId) => this.#revisionData(revisionId)),
        })),
      changes: (cursor, _signal, limit) =>
        answer(() => {
          if (expired()) return problem(410, 'cursor_expired');
          const from = Number(cursor);
          const changes = this.#feed.slice(
            from,
            from + Math.min(limit, 1 + this.random.below(4)),
          );
          return {
            ok: true as const,
            value: {
              changes,
              nextCursor: String(from + changes.length),
              nextMark: markAt(String(from + changes.length)),
            },
          };
        }),
      checkVersions: (versions) =>
        answer(() => ({
          ok: true as const,
          value: versions.map(({ revisionId }) =>
            this.#revisions.has(revisionId)
              ? ('known' as const)
              : ('unknown' as const),
          ),
        })),
    };
  }

  #revisionData(revisionId: string): RevisionData {
    const stored = this.#revisions.get(revisionId) ?? never();
    return {
      ...toSnapshotFile(stored),
      digest: revisionId,
      text: new TextDecoder().decode(bytesOfWords(stored.words)),
      document: base64(bytesOfWords(stored.words)),
      epoch: 1,
      serverTime: null,
    };
  }

  /** Whether a request carries a saved revision under another identity. */
  repeats(input: ChangesetInput): boolean {
    return (
      !this.#receipts.has(input.mutationId) &&
      input.revisions.some(({ id }) => this.#revisions.has(id))
    );
  }
}

const markAt = (cursor: string): string => `1-${cursor}`;

function toSnapshotFile(file: ServerFile): SnapshotFile {
  return {
    fileId: file.fileId,
    revisionId: file.head,
    path: file.path,
    fileKind: 'note',
    deleted: file.deleted,
  };
}

/** Whether one revision changes only the name of its note. */
export const isRename = ({
  deleted,
  restoredFrom,
  content,
}: RevisionInput): boolean =>
  !deleted &&
  restoredFrom === null &&
  content.kind === 'markdown' &&
  content.document.work.kind === 'none';

/** The words that one revision adds. */
export function updateOf(revision: RevisionInput): Words {
  return revision.content.kind === 'markdown' &&
    revision.content.document.work.kind === 'update'
    ? wordsOfBytes(revision.content.document.work.update)
    : new Set();
}

export function never(): never {
  throw new Error('The model lost a value that it wrote.');
}
