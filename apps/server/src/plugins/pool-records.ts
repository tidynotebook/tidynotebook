/** The log records of the database pools. Only a fault or a slow write makes one. */
import type { Logger } from '@tidynotebook/logging';
import { setPoolObserver } from '@tidynotebook/storage-server';
import type { FastifyInstance } from 'fastify';

export function recordPoolFaults(app: FastifyInstance, logger: Logger): void {
  setPoolObserver({
    slowWrite: (pool, verb, durationMs) => {
      logger.emit(
        verb === 'commit' ? 'database.commit_slow' : 'database.write_slow',
        { pool, verb, durationMs: Math.round(durationMs) },
      );
    },
    checkout: (pool, waitMs, outcome) => {
      if (outcome !== 'ok')
        logger.emit('database.checkout_failed', {
          pool,
          waitMs: Math.round(waitMs),
          cause: outcome,
        });
    },
    queryStart: (pool, verb) => (fault) => {
      if (fault !== null)
        logger.emit('database.query_failed', {
          pool,
          kind: fault,
          verb,
        });
    },
  });
  app.addHook('onClose', async () => {
    setPoolObserver(null);
  });
}
