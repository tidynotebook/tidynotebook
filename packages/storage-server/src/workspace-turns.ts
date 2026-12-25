/**
 * The work that a server does after its start on the notes of a workspace.
 *
 * One process works on one batch at a time, and the workspaces that wait take
 * turns, so a large workspace holds up no other. Work whose answer a person
 * waits for goes before the other work, which still gets its share. A stop loses
 * one batch at most.
 */
import { setTimeout as pause } from 'node:timers/promises';
import { isOperationalError } from '@tidynotebook/core';
import { WorkspaceUnavailableError } from './workspace-store/errors.ts';

/** The kinds of work that a request waits for. */
const awaitedKinds: ReadonlySet<string> = new Set(['tags']);

/** The most batches of awaited work in a row while other work waits. */
const awaitedInRow = 4;

/** Does one batch, and answers whether more work can follow. */
type Batch = () => Promise<boolean>;

type Turn = {
  readonly kind: string;
  readonly batch: Batch;
  readonly ended: PromiseWithResolvers<void>;
};

export type WorkspaceTurns = {
  /**
   * The end of the work of this kind on the workspace. It starts the work when
   * none waits, and gives `undefined` when `most` workspaces wait for this
   * kind. Work that the database or a lost access ends has a normal end.
   */
  readonly join: (
    kind: string,
    workspaceId: string,
    most: number,
    start: () => Batch,
  ) => Promise<void> | undefined;
  readonly stop: () => Promise<void>;
};

/** A failure after which the notes wait for the next start of the work. */
function endsWork(error: unknown): boolean {
  return (
    isOperationalError(error) || error instanceof WorkspaceUnavailableError
  );
}

/** `restMs` is the rest between two batches, for the other work of the server. */
export function createWorkspaceTurns(restMs: number): WorkspaceTurns {
  const turns = new Map<string, Turn>();
  let working = Promise.resolve();
  let stopped = false;
  let inRow = 0;

  /** The next turn: the awaited work first, but not without end. */
  const nextTurn = (): [string, Turn] | undefined => {
    const waiting = [...turns];
    const awaited = waiting.find(([, { kind }]) => awaitedKinds.has(kind));
    const other = waiting.find(([, { kind }]) => !awaitedKinds.has(kind));
    if (awaited === undefined || other === undefined || inRow >= awaitedInRow) {
      inRow = 0;
      return other ?? awaited;
    }
    inRow += 1;
    return awaited;
  };

  const work = async (): Promise<void> => {
    for (;;) {
      const next = nextTurn();
      if (next === undefined) return;
      const [key, turn] = next;
      let more = false;
      try {
        if (!stopped) more = await turn.batch();
      } catch (error) {
        if (!endsWork(error)) turn.ended.reject(error);
      }
      turns.delete(key);
      if (!more) {
        turn.ended.resolve();
        continue;
      }
      turns.set(key, turn);
      await pause(restMs);
    }
  };

  return {
    join(kind, workspaceId, most, start) {
      const key = `${kind}:${workspaceId}`;
      const running = turns.get(key);
      if (running !== undefined) return running.ended.promise;
      const waiting = [...turns.values()].filter((turn) => turn.kind === kind);
      if (stopped || waiting.length >= most) return undefined;
      const ended = Promise.withResolvers<void>();
      // A failure can come when no caller waits for it any more.
      ended.promise.catch(() => undefined);
      const idle = turns.size === 0;
      turns.set(key, { kind, batch: start(), ended });
      if (idle) working = work();
      return ended.promise;
    },
    async stop() {
      stopped = true;
      await working;
    },
  };
}
