import type { EngineOperations, LeaseGate } from './engine.ts';

/** One pass of an engine, whose requests end with it. */
export type EnginePass = {
  readonly signal: AbortSignal;
  readonly startedAt: number;
  /** The operations of the engine. Each save asks for the lease first. */
  readonly operations: EngineOperations;
  /** Whether the pass ended because the tab lost the lease before a save. */
  readonly isLeaseLost: () => boolean;
  readonly end: () => void;
};

/**
 * Starts one pass, which ends when `run` aborts.
 *
 * A page can stop for minutes between two requests, and another tab can have
 * the lease then. The lease is therefore read directly before each try of a
 * save, and not only at the start of the pass. A request that is already on
 * its way cannot be taken back, and the server applies it one time.
 */
export function startPass(
  run: AbortSignal,
  lease: LeaseGate,
  operations: EngineOperations,
  startedAt: number,
): EnginePass {
  const pass = new AbortController();
  let leaseLost = false;
  const end = (): void => {
    run.removeEventListener('abort', end);
    pass.abort();
  };
  run.addEventListener('abort', end, { once: true });

  const whenHeld =
    <Input, Answer>(
      send: (input: Input, signal: AbortSignal) => Promise<Answer>,
    ) =>
    async (input: Input, signal: AbortSignal): Promise<Answer> => {
      if (!(await lease.hold())) {
        leaseLost = true;
        end();
      }
      // The pass can also have ended while the store read the lease.
      signal.throwIfAborted();
      return send(input, signal);
    };
  const { sendTask, returnTasks } = operations;
  return {
    signal: pass.signal,
    startedAt,
    operations: {
      ...operations,
      commit: whenHeld((input, signal) => operations.commit(input, signal)),
      ...(sendTask === undefined ? {} : { sendTask: whenHeld(sendTask) }),
      ...(returnTasks && { returnTasks: whenHeld(returnTasks) }),
    },
    isLeaseLost: () => leaseLost,
    end,
  };
}
