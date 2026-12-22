/** The commands `pnpm dev` and `pnpm preview`. */
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import type pg from 'pg';
import {
  connect,
  dropDatabase,
  registrationOf,
  runningCopy,
  serverOf,
  stopCopy,
  takeRunningLock,
  withSetupLock,
} from './postgres.ts';
import { DevError, originOf, stateOf, type Command } from './worktree.ts';

const worktree = resolve(import.meta.dirname, '../../..');

const help = `Usage: pnpm dev [stop | reset]
       pnpm preview [stop | reset]

  pnpm dev         Runs the application of this worktree from source, with hot
                   reload. Use it for all normal work.
  pnpm preview     Builds the application and runs it as users get it. Use it
                   when the result depends on the build, for example the service
                   worker and offline start, the bundle, the security headers,
                   or the stylesheet of a published page. It does not follow an
                   edit.

Each one runs until Ctrl+C or "stop", and prints one address, which stays the
same for each start. Both use the database, the first account and the files of
the worktree, so only one of them runs at a time. More than one worktree can run
at the same time.

  stop     Stops the one that runs. The data stays.
  reset    Stops it, then drops the database of this worktree and deletes its
           stored files. The next start makes new ones. Use it when the
           migrations of the branch changed.

A new migration applies at the next start. A start also drops the database of
each worktree whose folder does not exist any more. Stop the application before
you remove its worktree.

The file .local-app/dev/server.env holds the secrets of the worktree. Add a
TIDYNOTEBOOK_ setting of the server there, and start again.

They need PostgreSQL 18 on this computer. PGHOST and PGPORT name another address
than 127.0.0.1:5432.
`;

async function start(
  client: pg.Client,
  server: ReturnType<typeof serverOf>,
  command: Command,
): Promise<void> {
  if (await takeRunningLock(client, worktree)) {
    const { run } = await import('./run.ts');
    await run(client, server, worktree, command);
    return;
  }
  const running = (await runningCopy(client, worktree))?.command ?? command;
  const registration = await registrationOf(client, worktree);
  process.stdout.write(
    `"pnpm ${running}" runs already in this worktree${registration === null ? '' : `: ${originOf(registration, running)}`}\nStop it with "pnpm dev stop".\n`,
  );
  if (running !== command) process.exitCode = 1;
}

async function reset(client: pg.Client): Promise<void> {
  await stopCopy(client, worktree);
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
  const [name, action, ...rest] = argv;
  const command = name === 'preview' ? 'preview' : 'dev';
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
    const client = await connect(server, command);
    try {
      if (action === undefined) await start(client, server, command);
      else if (action === 'reset') await reset(client);
      else {
        const stopped = await stopCopy(client, worktree);
        process.stdout.write(
          stopped === null
            ? 'The application of this worktree does not run.\n'
            : `Stopped "pnpm ${stopped}" of this worktree.\n`,
        );
      }
    } finally {
      await client.end().catch(() => undefined);
    }
  } catch (error) {
    if (!(error instanceof DevError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
