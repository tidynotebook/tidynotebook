/** Reads which protocol the server speaks, and what it can do for a pass. */
import { syncProtocolVersion } from '@tidynotebook/core';
import type { EngineOperations } from './engine.ts';
import {
  protocolFit,
  servedProtocolOfProblem,
  type ProtocolFit,
} from './protocol.ts';
import { SyncFailedError, type SyncContext } from './queue.ts';
import { readWithRetry } from './send.ts';
import type { SnapshotNetwork } from './snapshot.ts';

/** How this client stands against the server, and what a pass uses of it. */
type ServedProtocol = {
  readonly fit: ProtocolFit;
  readonly reads: Pick<
    SnapshotNetwork,
    'checkVersions' | 'returnTasks' | 'revisionBatch'
  >;
};

/**
 * Reads the protocol of the server, or `null` when the read failed in transport
 * and a later cycle asks again.
 *
 * A failure that names no legacy server is not a protocol answer, so it
 * stops the cycle as an unexpected answer and sends nothing.
 */
export async function readServedProtocol(
  operations: EngineOperations,
  ctx: SyncContext,
): Promise<ServedProtocol | null> {
  const outcome = await readWithRetry(ctx, (signal) =>
    operations.syncProtocol(signal),
  );
  if (outcome === null) return null;
  if (outcome.ok) {
    const { versions, snapshotRevisionBatches, ...served } = outcome.value;
    const takesBack =
      ctx.history !== undefined &&
      served.cursorMarks === true &&
      served.versionChecks === true &&
      served.taskReturns === true;
    return {
      fit: protocolFit(syncProtocolVersion, { kind: 'served', versions }),
      reads: {
        checkVersions: takesBack ? operations.checkVersions : undefined,
        returnTasks: takesBack ? operations.returnTasks : undefined,
        revisionBatch:
          snapshotRevisionBatches === true
            ? operations.revisionBatch
            : undefined,
      },
    };
  }
  const served = servedProtocolOfProblem(outcome.problem);
  if (served === null)
    throw new SyncFailedError(outcome.problem.code, outcome.problem.status);
  return {
    fit: protocolFit(syncProtocolVersion, served),
    reads: {
      revisionBatch: undefined,
      checkVersions: undefined,
      returnTasks: undefined,
    },
  };
}
