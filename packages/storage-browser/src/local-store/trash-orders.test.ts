/**
 * Order tests of the store for one note that goes to Trash and comes back.
 *
 * Each case gives this device and the server a random order of words, new
 * names, deletions, restores, lost answers, reads of the feed and full
 * downloads. A small server follows the rules of `commitChangeset`. No word may
 * be lost, no older name may come back, and the device ends with the note as
 * the server has it. The seeds are fixed, and a failure names its seed and the
 * fewest steps that still fail.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { contentDigest, type AcceptedChangeset } from '@tidynotebook/core';
import {
  applyDocumentUpdate,
  documentStateVector,
  encodeDocumentDelta,
  observeDocument,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';
import {
  isLocalStorageError,
  type LocalStore,
  type QueueEntry,
  type RemoteChange,
} from '@tidynotebook/sync';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLocalStore } from './index.ts';

const place = ['me', 'area'] as const;
const note = [...place, 'note'] as const;

const actions = [
  'type',
  'type',
  'save',
  'save',
  'unwritten',
  'rename',
  'trash',
  'restore',
  'restore',
  'send',
  'send',
  'lost answer',
  'read',
  'read',
  'download',
  'type elsewhere',
  'rename elsewhere',
  'trash elsewhere',
  'trash elsewhere',
  'restore elsewhere',
] as const;

type Action = (typeof actions)[number];

const added = (text: string, word: string): string => `${text} ${word}`;

function edited(bytes: Uint8Array, word: string) {
  const next = replaceDocumentText(bytes, added(readDocumentText(bytes), word));
  assert.ok(next.ok);
  return {
    bytes: next.value.document,
    update: encodeDocumentDelta(
      next.value.document,
      documentStateVector(bytes),
    ),
  };
}

type Version = {
  readonly id: string;
  readonly path: string;
  readonly deleted: boolean;
};

/** The server, with the one note. */
class Server {
  bytes = startDocument('Text');
  head: Version = { id: 'head', path: 'Plan.md', deleted: false };
  renamedBack = false;
  readonly feed: RemoteChange[] = [];
  readonly #paths = new Map([['head', 'Plan.md']]);
  readonly #answers = new Map<string, AcceptedChangeset>();
  #made = 0;

  get cursor(): string {
    return String(this.feed.length);
  }

  async #write(version: Version, bytes: Uint8Array): Promise<void> {
    const isBack = this.head.deleted && !version.deleted;
    const base = isBack ? startDocument('') : this.bytes;
    if (version.path !== this.head.path)
      this.renamedBack ||= [...this.#paths.values()].includes(version.path);
    this.#paths.set(version.id, version.path);
    this.bytes = bytes;
    this.head = version;
    const text = version.deleted ? '' : readDocumentText(bytes);
    this.feed.push({
      file: {
        fileId: 'note',
        path: version.path,
        fileKind: 'note',
        deleted: version.deleted,
        revisionId: version.id,
        digest: await contentDigest(text),
        text: null,
        document: {
          kind: 'update',
          bytes: encodeDocumentDelta(bytes, documentStateVector(base)),
          epoch: 1,
        },
      },
      purgedFileId: null,
    });
  }

  /** Another device changes the note. */
  async change(change: Partial<Version>, word?: string): Promise<void> {
    this.#made += 1;
    const id = `elsewhere-${this.#made}`;
    const bytes =
      word === undefined ? this.bytes : edited(this.bytes, word).bytes;
    await this.#write({ ...this.head, ...change, id }, bytes);
  }

  /** Takes one save, or refuses it with `null` because the note is in Trash. */
  async take({ input }: QueueEntry): Promise<AcceptedChangeset | null> {
    const known = this.#answers.get(input.mutationId);
    if (known !== undefined) return known;
    const [revision, ...others] = input.revisions;
    assert.ok(revision?.content.kind === 'markdown' && others.length === 0);
    const { work } = revision.content.document;
    let bytes = this.bytes;
    if (work.kind === 'update' && !revision.deleted) {
      const applied = applyDocumentUpdate(bytes, work.update);
      assert.ok(applied.ok, 'the save builds on words that the server lacks');
      bytes = applied.value.document;
    }
    const isSame = Buffer.from(observeDocument(bytes)).equals(
      observeDocument(this.bytes),
    );
    const isRestore = revision.restoredFrom === this.head.id;
    const stays = this.head.deleted && !isRestore;
    if (stays && !revision.deleted && !isSame) return null;
    const seen = this.#paths.get(input.expectedHeads['note'] ?? '');
    assert.ok(seen, 'the save expects a version that the server lacks');
    const version = {
      id: revision.id,
      path: revision.path === seen ? this.head.path : revision.path,
      deleted: revision.deleted || stays,
    };
    const parents = [this.head.id];
    await this.#write(version, bytes);
    const answer: AcceptedChangeset = {
      mutationId: input.mutationId,
      revisionIds: [version.id],
      cursor: this.cursor,
      revisions: [
        {
          revisionId: version.id,
          fileId: 'note',
          parents,
          path: version.path,
          deleted: version.deleted,
          digest: '',
          size: 0,
          actorAccountId: 'me',
          serverTime: '2026-12-26T10:00:00.000Z',
          message: null,
          epoch: 1,
          acceptedState: null,
          merged: false,
        },
      ],
      superseded: [],
    };
    this.#answers.set(input.mutationId, answer);
    return answer;
  }
}

class Run {
  readonly server = new Server();
  readonly store: LocalStore;
  readonly words: string[] = [];
  readonly renames: string[] = [];
  /** Whether a draft can hold text that did not reach the document. */
  #isUnwritten = false;
  #count = 0;

  constructor(store: LocalStore) {
    this.store = store;
  }

  #next(): number {
    this.#count += 1;
    return this.#count;
  }

  async #open() {
    const cached = await this.store.readCachedNote(...note);
    return cached === null || cached.deleted || cached.document === null
      ? null
      : { ...cached, document: cached.document };
  }

  async #isListed(): Promise<boolean> {
    const [file] = await this.store.listAcceptedFiles(...place);
    return file?.deleted === false;
  }

  async #holdsUnwritten(): Promise<boolean> {
    this.#isUnwritten &&=
      (await this.store.readDraft(...place, 'copy')) !== null;
    return this.#isUnwritten;
  }

  async #draft(text: string, documentVector: Uint8Array | null) {
    const cached = await this.store.readCachedNote(...note);
    return {
      accountId: 'me',
      workspaceId: 'area',
      workingCopyId: 'copy',
      fileId: 'note',
      baseRevisionId: cached?.baseRevisionId ?? null,
      text,
      path: cached?.path ?? 'Plan.md',
      deleted: false,
      sequence: this.#next(),
      documentVector,
    };
  }

  async act(action: Action): Promise<void> {
    const { server, store } = this;
    const open = await this.#open();
    const isUnwritten = await this.#holdsUnwritten();
    // An answer can take the note off the list before its editor closes.
    const isListed = await this.#isListed();
    if (action === 'type' || action === 'unwritten') {
      if (open === null || isUnwritten) return;
      if (action === 'unwritten' && !isListed) return;
      const word = `word${this.#next()}`;
      const { bytes, update } = edited(open.document.bytes, word);
      this.words.push(word);
      if (action === 'type')
        await store.appendNoteWork(...note, 1, update, 'copy');
      else this.#isUnwritten = true;
      await store.saveDraft(
        await this.#draft(
          readDocumentText(bytes),
          action === 'type' ? documentStateVector(bytes) : null,
        ),
      );
    } else if (action === 'save') {
      if (open === null || isUnwritten || !isListed) return;
      const { bytes } = open.document;
      const draft = await this.#draft(
        readDocumentText(bytes),
        documentStateVector(bytes),
      );
      await store.checkpoint(draft, null, { kind: 'document', epoch: 1 });
    } else if (action === 'rename') {
      if (open === null) return;
      const toPath = `Name ${this.#next()}.md`;
      this.renames.push(toPath);
      await store.moveFiles(...place, [{ fileId: 'note', toPath }]);
    } else if (action === 'trash') {
      if (open !== null && !isUnwritten)
        await store.trashFiles(...place, ['note']);
    } else if (action === 'restore') await this.restore();
    else if (action === 'send') await this.send();
    else if (action === 'lost answer') await this.send(true);
    else if (action === 'read') await this.read();
    else if (action === 'download') await this.download();
    else if (action === 'restore elsewhere') {
      if (server.head.deleted) await server.change({ deleted: false });
    } else if (server.head.deleted) return;
    else if (action === 'trash elsewhere')
      await server.change({ deleted: true });
    else if (action === 'rename elsewhere')
      await server.change({ path: `Elsewhere ${this.#next()}.md` });
    else {
      const word = `word${this.#next()}`;
      this.words.push(word);
      await server.change({}, word);
    }
  }

  /** The person restores the note, as `restoreNote` of the app does it. */
  async restore(): Promise<void> {
    try {
      await this.store.restoreFile(...note);
    } catch (failure: unknown) {
      if (!isLocalStorageError(failure) || failure.kind !== 'stale')
        throw failure;
      if (this.server.head.deleted)
        await this.server.change({ deleted: false });
    }
  }

  async read(): Promise<void> {
    const cursor = await this.store.readCursor(...place);
    if (cursor === null) return this.download();
    const { feed } = this.server;
    const changes = feed.slice(Number(cursor));
    await this.store.applyRemoteChanges(
      ...place,
      changes,
      this.server.cursor,
      cursor,
    );
  }

  /** A full download, which leaves out a note in Trash. */
  async download(): Promise<void> {
    const { store, server } = this;
    const { id, path, deleted } = server.head;
    const token = `token ${this.#next()}`;
    const text = readDocumentText(server.bytes);
    await store.stageSnapshot(
      ...place,
      token,
      deleted ? [] : [id],
      server.cursor,
      await store.readCursor(...place),
      'tab',
      [],
      2,
    );
    if (!deleted)
      await store.storeSnapshotRevision(...place, {
        token,
        revisionId: id,
        fileId: 'note',
        path,
        kind: 'note',
        deleted,
        digest: await contentDigest(text),
        text,
        document: server.bytes,
        epoch: 1,
        serverTime: null,
      });
    await store.activateSnapshot(token);
  }

  /** Sends the first save, as `submitSingle` of the engine does it. */
  async send(isLost = false, isSecondTime = false): Promise<void> {
    const { store, server } = this;
    const waits = await store.pending(...place);
    const entry = waits.find(({ state }) => state !== 'conflict');
    if (entry === undefined) return;
    const { mutationId } = entry.input;
    await store.markSending('me', mutationId, mutationId);
    const answer = await server.take(entry);
    if (isLost) return;
    if (answer !== null) return store.acknowledge('me', [answer]);
    if (!isSecondTime) await this.read();
    await store.keepInTrash(...place, ['note'], isSecondTime);
    const isLeft = (await store.pending(...place)).some(
      ({ input }) => input.mutationId === mutationId,
    );
    assert.ok(!isLeft || !isSecondTime, 'a refused save stays in the queue');
    if (isLeft) await this.send(false, true);
  }

  /** The device sends and reads until nothing waits. */
  async settle(): Promise<void> {
    for (let round = 0; round < 40; round += 1) {
      await this.read();
      const waits = await this.store.pending(...place);
      if (waits.length > 0) {
        await this.send();
        continue;
      }
      // The app saves the words of a note that came back.
      const [words] = await this.store.waitingWords(...place);
      if (words?.sendsAtStart !== true || (await this.#holdsUnwritten()))
        return;
      await this.act('save');
    }
    assert.fail('a save never leaves the device');
  }

  async check(): Promise<void> {
    const { store, server } = this;
    await this.settle();
    // The first Restore can meet a deletion that the device cannot know.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const isLive = !server.head.deleted;
      assert.equal(await this.#isListed(), isLive, 'the place differs');
      await this.restore();
      await this.settle();
    }
    assert.equal(server.head.deleted, false, 'the note does not come back');
    const cached = await store.readCachedNote(...note);
    assert.ok(cached);
    // A stale note keeps the name of its draft until the person decides.
    if (!cached.stale)
      assert.equal(cached.path, server.head.path, 'the name differs');
    assert.equal(server.renamedBack, false, 'an older name came back');
    const kept = await store.recover(...place);
    const found = [
      readDocumentText(server.bytes),
      // An open of the note takes the text of its draft.
      cached.text,
      ...kept.map(({ text }) => text),
    ]
      .join(' ')
      .split(/\s+/);
    for (const word of this.words)
      assert.ok(found.includes(word), `the ${word} is lost`);
    // The next open of the note joins the text of such a draft and saves it.
    if (await this.#holdsUnwritten()) return;
    const waiting = await store.waitingWords(...place);
    assert.deepEqual(waiting, [], 'words still wait');
  }
}

async function failureOf(steps: readonly Action[]): Promise<unknown> {
  const store = await openLocalStore('https://notes.example.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange,
  });
  try {
    const run = new Run(store);
    await run.download();
    for (const step of steps) await run.act(step);
    await run.check();
    return null;
  } catch (error: unknown) {
    return error;
  } finally {
    await store.close();
  }
}

/** Removes each step that the failure does not need. */
async function shortest(steps: readonly Action[]): Promise<readonly Action[]> {
  let kept = steps;
  for (let index = kept.length - 1; index >= 0; index -= 1) {
    const fewer = kept.filter((_step, at) => at !== index);
    if ((await failureOf(fewer)) !== null) kept = fewer;
  }
  return kept;
}

/** The mulberry32 generator. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

await test('no word and no name is lost in any order of work and Trash', async () => {
  for (let seed = 1; seed <= 150; seed += 1) {
    const next = seededRandom(seed);
    const steps = Array.from(
      { length: 5 + Math.floor(next() * 12) },
      () => actions[Math.floor(next() * actions.length)] ?? 'read',
    );
    if ((await failureOf(steps)) === null) continue;
    const fewest = await shortest(steps);
    assert.fail(
      `Seed ${seed} fails with ${JSON.stringify(fewest)}: ${String(await failureOf(fewest))}`,
    );
  }
});
