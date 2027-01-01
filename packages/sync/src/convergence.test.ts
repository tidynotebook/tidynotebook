/**
 * Order tests of the sync engine.
 *
 * Each case gives two devices a random order of edits, saves, new names, moves,
 * deletions, restores, full downloads, lost connections, lost answers, closed
 * tabs and passes of the real engine, against a model of the server. The seeds are fixed, so each run reads the same cases. A
 * failure names its seed and the fewest steps that still fail.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { ModelDevice } from '../test-data/model-device.ts';
import {
  ModelServer,
  partsOfPath,
  wordsOfText,
} from '../test-data/model-server.ts';
import { seededRandom } from '../test-data/random.ts';
import { createSyncEngine } from './engine.ts';
import type { Draft } from './local-port.ts';

const accountId = 'account-1';
const workspaceId = 'workspace-1';
const pollIntervalMs = 15_000;

/** The refusals that a correct client can get from the server. */
const expectedRefusals = new Set([
  'managed_quota_exceeded',
  'unseen_work',
  'internal_error',
]);

const actions = [
  'create',
  'type',
  'type',
  'type',
  'save',
  'save',
  'trash',
  'offline',
  'online',
  'sync',
  'sync',
  'sync',
] as const;

type Action =
  (typeof actions)[number] | 'restore' | 'rename' | 'move' | 'download';
type Choices = readonly [Action, ...Action[]];

type Step = {
  readonly device: number;
  readonly action: Action;
  readonly seed: number;
};

/** One device with what its person did, which no sync may change. */
type Person = {
  readonly device: ModelDevice;
  readonly dirty: Map<string, Draft>;
  readonly saved: Map<string, Set<string>>;
  /** The versions that gave a note a new name or a new folder, with that part. */
  readonly renames: Map<string, string>;
  offline: boolean;
  syncing: boolean;
  wake: () => void;
};

class Run {
  /** What the person can do while a request travels. */
  readonly meanwhile: Choices;
  readonly followsHistory: boolean;

  constructor({ meanwhile, followsHistory }: Work) {
    this.meanwhile = meanwhile;
    this.followsHistory = followsHistory === true;
  }

  readonly server = new ModelServer();
  readonly refusals: string[] = [];
  /** The requests that carried a saved revision under another identity. */
  readonly repeated: string[] = [];
  readonly people: readonly Person[] = ['left', 'right'].map((name) => ({
    device: new ModelDevice(name, accountId, workspaceId),
    dirty: new Map(),
    saved: new Map(),
    renames: new Map(),
    offline: false,
    syncing: false,
    wake: () => {},
  }));

  async step({ device, action, seed }: Step): Promise<void> {
    this.server.random = seededRandom(seed);
    const person = this.people[device];
    assert.ok(person);
    await this.act(person, action);
    for (const one of this.people)
      assert.deepEqual(
        [...one.device.drafts.values()],
        [...one.dirty.values()],
        'a dirty working copy changed',
      );
  }

  async act(person: Person, action: Step['action']): Promise<void> {
    const { device } = person;
    const { random } = this.server;
    const open = device.openNotes();
    const note = open[random.below(open.length)];
    if (action === 'offline') person.offline = true;
    else if (action === 'online') person.offline = false;
    else if (action === 'sync') await this.sync(person);
    else if (action === 'create') {
      const fileId = device.newId('note');
      await this.type(person, fileId);
      await this.save(person, fileId);
    } else if (action === 'restore') {
      const trashed = device.trashedNotes();
      const back = trashed[random.below(trashed.length)];
      if (back === undefined) return;
      if (!device.restore(back) && !person.offline)
        this.server.restore(back, device.newId('restored'));
      person.wake();
    } else if (action === 'download') {
      // The server no longer has the changes since the cursor of the device.
      device.cursors.clear();
      person.wake();
    } else if (note === undefined) return;
    else if (action === 'type') await this.type(person, note);
    else if (action === 'save') await this.save(person, note);
    else if (action === 'rename' || action === 'move')
      this.rename(person, note, action);
    else await this.trash(person, note);
  }

  async type(person: Person, fileId: string): Promise<void> {
    const word = person.device.newId('word');
    const draft = person.device.draftWith(fileId, word);
    person.dirty.set(draft.workingCopyId, draft);
    await person.device.saveDraft(draft);
  }

  async save(person: Person, fileId: string): Promise<void> {
    const draft = person.dirty.get(`copy-${fileId}`);
    if (draft === undefined) return;
    person.dirty.delete(draft.workingCopyId);
    const saved = person.saved.get(fileId) ?? new Set();
    for (const word of wordsOfText(draft.text)) saved.add(word);
    person.saved.set(fileId, saved);
    await person.device.checkpoint(draft, null);
    person.wake();
  }

  /** A new name keeps the folder that the device shows, and a move the name. */
  rename(person: Person, fileId: string, action: 'rename' | 'move'): void {
    const { device } = person;
    if (device.trashedNotes().includes(fileId)) return;
    // Only a note that has a version has a name to change.
    if (!device.documents.has(fileId)) return;
    const [folder, name] = partsOfPath(device.draftWith(fileId, '').path);
    const isMove = action === 'move';
    const part = device.newId(action) + (isMove ? '/' : '.md');
    const path = isMove ? part + name : folder + part;
    person.renames.set(device.rename(fileId, path), part);
    person.wake();
  }

  /** The person moves a clean note to Trash. */
  async trash(person: Person, fileId: string): Promise<void> {
    if (person.dirty.has(`copy-${fileId}`)) return;
    const path = person.device.mirror.get(fileId)?.path ?? `${fileId}.md`;
    await person.device.checkpoint(
      {
        accountId,
        workspaceId,
        workingCopyId: `trash-${fileId}`,
        fileId,
        baseRevisionId: null,
        text: '',
        path,
        deleted: true,
        sequence: 1,
      },
      null,
    );
    person.wake();
  }

  /** Runs the engine until its first rest, or until the tab closes. */
  async sync(person: Person): Promise<void> {
    const { device } = person;
    person.syncing = true;
    // A pass that ends early leaves a request of its own behind.
    const travelling: Promise<unknown>[] = [];
    const closed = Promise.withResolvers<void>();
    device.aroundAnswer = () => {
      const { faults, random } = this.server;
      if (!faults || !random.chance(0.1)) return Promise.resolve();
      closed.resolve();
      return new Promise(() => {});
    };
    const operations = this.server.operations(accountId, {
      offline: () => person.offline,
      between: () => this.between(person),
      sent: (request) => {
        travelling.push(request);
      },
    });
    const engine = createSyncEngine(device, accountId, workspaceId, {
      ownerId: device.name,
      followsHistory: this.followsHistory,
      clock: () => device.nowMs,
      random: () => 0,
      id: () => device.newId('id'),
      pollIntervalMs,
      sleep: (ms) => {
        if (ms < pollIntervalMs) return Promise.resolve();
        engine.stop();
        // The next pass comes after the wait of each save that failed.
        device.nowMs += 3_600_000;
        return Promise.reject(new DOMException('The test ends.', 'AbortError'));
      },
      announce: (notice) => {
        if (notice.kind === 'preserved') this.refusals.push(notice.code);
      },
      operations: {
        ...operations,
        commit: (input, signal) => {
          if (this.server.repeats(input)) this.repeated.push(input.mutationId);
          return operations.commit(input, signal);
        },
      },
    });
    person.wake = () => {
      engine.requestSync();
    };
    await Promise.race([
      engine.run(new AbortController().signal),
      closed.promise,
    ]);
    await Promise.allSettled(travelling);
    device.saveWaitingWords();
    person.wake = () => {};
    person.syncing = false;
  }

  /** What can occur while a request of this device travels. */
  async between(person: Person): Promise<void> {
    const { faults, random } = this.server;
    if (!faults || !random.chance(0.15)) return;
    const other = this.people.find((one) => one !== person);
    if (other !== undefined && !other.syncing && random.chance(0.4))
      await this.act(other, 'sync');
    else await this.act(person, random.pick(this.meanwhile));
  }

  /** Both devices come online, save their work and read to the end. */
  async settle(): Promise<void> {
    this.server.faults = false;
    for (const person of this.people) {
      person.offline = false;
      for (const { fileId } of [...person.dirty.values()])
        await this.save(person, fileId);
    }
    const waits = async (): Promise<boolean> => {
      for (const { device } of this.people)
        for (const entry of await device.pending(accountId, workspaceId))
          if (entry.state !== 'conflict') return true;
      return false;
    };
    // The first read can bring a note back, whose words then go out.
    for (
      let round = 0;
      round < 30 && (round === 0 || (await waits()));
      round += 1
    )
      for (const person of this.people) await this.sync(person);
    assert.equal(await waits(), false, 'a queued save never left the device');
    for (const person of this.people) await this.sync(person);
  }

  /**
   * Each person restores the notes whose words wait on the device. The first
   * Restore can meet a deletion that the device cannot know, and the next one
   * then goes through the server.
   */
  async restoreWaiting(): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt += 1)
      for (const { device } of this.people) {
        for (const fileId of device.waitingNotes()) {
          assert.equal(this.server.files.get(fileId)?.deleted, true);
          if (!device.restore(fileId))
            this.server.restore(fileId, device.newId('restored'));
        }
        await this.settle();
      }
    for (const { device } of this.people)
      assert.deepEqual(device.waitingNotes(), [], 'words still wait');
  }

  check(): void {
    for (const code of this.refusals)
      assert.ok(expectedRefusals.has(code), `the server refused with ${code}`);
    const { files, accepted } = this.server;
    const served = new Map(
      [...files].map(([fileId, { head, path, deleted }]) => [
        fileId,
        { head, path, deleted },
      ]),
    );
    assert.deepEqual(
      this.server.renamedBack,
      [],
      'an older folder or name came back',
    );
    for (const { device, saved, renames } of this.people) {
      const kept = device.keptWords();
      const refused = [...device.entries.values()].flatMap(
        ({ input }) => input.revisions,
      );
      const parked = new Set(refused.map(({ id }) => id));
      // The person decides on a refused save, and its note stays until then.
      const undecided = new Set(refused.map(({ fileId }) => fileId));
      const listedHere = new Map(
        [...device.mirror].filter(
          ([fileId]) => !undecided.has(fileId) || !files.get(fileId)?.deleted,
        ),
      );
      for (const [id, part] of renames)
        assert.ok(
          this.server.pathOf(id)?.includes(part) === true || parked.has(id),
          `the new name of ${id} is lost`,
        );
      // A full download leaves out the notes in Trash.
      const listed = [...served].filter(
        ([fileId, { deleted }]) => !deleted || listedHere.has(fileId),
      );
      assert.deepEqual(
        listedHere,
        new Map(listed),
        `${device.name} holds other files than the server`,
      );
      for (const [fileId, file] of files) {
        const held = device.documents.get(fileId) ?? new Set();
        for (const word of accepted.get(fileId) ?? [])
          assert.ok(
            // A device that read a note first in Trash has no words of it.
            (held.has(word) || file.deleted) && file.words.has(word),
            `${device.name} lost the accepted ${word}`,
          );
        for (const word of held)
          assert.ok(
            file.words.has(word) || kept.has(word),
            `only ${device.name} holds ${word}`,
          );
      }
      for (const [fileId, words] of saved)
        for (const word of words)
          assert.ok(
            files.get(fileId)?.words.has(word) === true || kept.has(word),
            `the saved ${word} is lost`,
          );
    }
  }
}

/** What the persons of a set of cases do. */
type Work = {
  readonly actions: Choices;
  readonly meanwhile: Choices;
  readonly cases: number;
  /**
   * Whether a saved revision can go again in another request. A save of a
   * batch does that when the server fails after a lost answer, and the server
   * then finds the save and writes nothing.
   */
  readonly repeats: boolean;
  /** Whether the engine compares its history with the one of the server. */
  readonly followsHistory?: boolean;
};

async function failureOf(work: Work, steps: readonly Step[]): Promise<unknown> {
  const run = new Run(work);
  try {
    for (const step of steps) await run.step(step);
    await run.settle();
    await run.restoreWaiting();
    run.check();
    if (!work.repeats)
      assert.deepEqual(run.repeated, [], 'a saved revision was sent again');
    return null;
  } catch (error: unknown) {
    return error;
  }
}

/** Removes each step that the failure does not need. */
async function shortest(
  work: Work,
  steps: readonly Step[],
): Promise<readonly Step[]> {
  let kept = steps;
  for (let index = kept.length - 1; index >= 0; index -= 1) {
    const fewer = kept.filter((_step, at) => at !== index);
    if ((await failureOf(work, fewer)) !== null) kept = fewer;
  }
  return kept;
}

async function agreeAfterAnyOrder(work: Work): Promise<void> {
  for (let seed = 1; seed <= work.cases; seed += 1) {
    const random = seededRandom(seed);
    const steps = Array.from({ length: 8 + random.below(24) }, () => ({
      device: random.below(2),
      action: random.pick(work.actions),
      seed: random.below(2 ** 31),
    }));
    if ((await failureOf(work, steps)) === null) continue;
    const fewest = await shortest(work, steps);
    assert.fail(
      `Seed ${String(seed)} fails with ${JSON.stringify(fewest)}: ${String(await failureOf(work, fewest))}`,
    );
  }
}

const meanwhile = ['type', 'save', 'create', 'trash'] as const;

await test('two devices agree after any order of work and lost connections', () =>
  agreeAfterAnyOrder({ actions, meanwhile, cases: 1500, repeats: false }));

const inTrash = {
  actions: [
    ...actions,
    'trash',
    'restore',
    'restore',
    'rename',
    'rename',
    'move',
    'move',
    'download',
  ],
  meanwhile: [...meanwhile, 'restore', 'rename', 'move'],
  cases: 1500,
  repeats: true,
} as const;

await test('two devices agree when notes come back from Trash', () =>
  agreeAfterAnyOrder(inTrash));

await test('two devices that follow the history of the server agree', () =>
  agreeAfterAnyOrder({ ...inTrash, followsHistory: true }));
