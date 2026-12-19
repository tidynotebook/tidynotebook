/** The command `pnpm dev`. */
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import type pg from 'pg';
import {
  connect,
  dropDatabase,
  registrationOf,
  runningProcess,
  serverOf,
  takeRunningLock,
  withSetupLock,
} from './postgres.ts';
import { DevError, originOf, stateOf } from './worktree.ts';

const worktree = resolve(import.meta.dirname, '../..');

const help = `Usage: pnpm dev [stop | reset]

  pnpm dev         Runs the application of this worktree from source, with hot
                   reload, until Ctrl+C or "pnpm dev stop". Use it for all
                   normal work. It makes and migrates the database of the
                   worktree, makes the first account, and prints one address.
                   The address stays the same for each start. More than one
                   worktree can run at the same time.
  pnpm dev stop    Stops the application of this worktree. The data stays.
  pnpm dev reset   Stops it, then drops the database of this worktree and
                   deletes its stored files. The next start makes new ones. Use
                   it when the migrations of the branch changed.

A new migration applies at the next start. The file .local-app/dev/server.env
holds the secrets of the worktree. Add a TIDYNOTEBOOK_ setting of the server
there, and start again.

It needs PostgreSQL 18 on this computer. PGHOST and PGPORT name another address
than 127.0.0.1:5432.
`;

/** Waits until no process holds the lock of this worktree. */
async function stop(client: pg.Client): Promise<boolean> {
  const running = await runningProcess(client, worktree);
  if (running === null) return false;
  process.kill(running, 'SIGTERM');
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if ((await runningProcess(client, worktree)) === null) return true;
    await delay(100);
  }
  throw new DevError(
    `The process ${String(running)} did not stop in 10 seconds.`,
  );
}

async function start(
  client: pg.Client,
  server: ReturnType<typeof serverOf>,
): Promise<void> {
  if (!(await takeRunningLock(client, worktree))) {
    const registration = await registrationOf(client, worktree);
    process.stdout.write(
      `The application of this worktree runs already${registration === null ? '' : `: ${originOf(registration)}`}\nStop it with "pnpm dev stop".\n`,
    );
    return;
  }
  const { run } = await import('./run.ts');
  await run(client, server, worktree);
}

async function reset(client: pg.Client): Promise<void> {
  await stop(client);
  const dropped = await withSetupLock(client, () =>
    dropDatabase(client, worktree),
  );
  rmSync(stateOf(worktree), { recursive: true, force: true });
  process.stdout.write(
    dropped === null
      ? 'This worktree has no database.\n'
      : `Dropped the database ${dropped} and deleted the files of this worktree.\n`,
  );
}

export async function main(argv: readonly string[]): Promise<void> {
  const [action, ...rest] = argv;
  if (action === '--help' || action === '-h' || action === 'help') {
    process.stdout.write(help);
    return;
  }
  if (
    rest.length > 0 ||
    (action !== undefined && action !== 'stop' && action !== 'reset')
  ) {
    process.stderr.write(help);
    process.exitCode = 1;
    return;
  }
  try {
    const server = serverOf(process.env);
    const client = await connect(server);
    try {
      if (action === undefined) await start(client, server);
      else if (action === 'reset') await reset(client);
      else
        process.stdout.write(
          (await stop(client))
            ? 'Stopped the application of this worktree.\n'
            : 'The application of this worktree does not run.\n',
        );
    } finally {
      await client.end().catch(() => undefined);
    }
  } catch (error) {
    if (!(error instanceof DevError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
