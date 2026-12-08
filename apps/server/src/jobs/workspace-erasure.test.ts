/** Checks the records of one tick of the workspace erase job. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, type LogRecord } from '@notesapp/logging';
import { runWorkspaceErasureTick } from './workspace-erasure.ts';

function recorded(): {
  readonly events: string[];
  readonly logger: ReturnType<typeof createLogger>;
} {
  const events: string[] = [];
  const logger = createLogger({
    write(record: LogRecord) {
      events.push(String(record['event']));
    },
  });
  return { events, logger };
}

await test('a tick that takes the lock and erases reports its completion', async () => {
  const { events, logger } = recorded();
  let erased = 0;
  await runWorkspaceErasureTick(
    async (run) => {
      await run();
      return true;
    },
    async () => {
      erased += 1;
    },
    logger,
    () => false,
  );
  assert.equal(erased, 1);
  assert.deepEqual(events, ['maintenance.completed']);
});

await test('a tick that finds the lock held by another replica reports nothing', async () => {
  const { events, logger } = recorded();
  let erased = 0;
  await runWorkspaceErasureTick(
    async () => false,
    async () => {
      erased += 1;
    },
    logger,
    () => false,
  );
  assert.equal(erased, 0);
  assert.deepEqual(events, []);
});

await test('a tick whose erase fails reports the failure', async () => {
  const { events, logger } = recorded();
  await runWorkspaceErasureTick(
    async (run) => {
      await run();
      return true;
    },
    async () => {
      throw new Error('erase failed');
    },
    logger,
    () => false,
  );
  assert.deepEqual(events, ['maintenance.failed']);
});
