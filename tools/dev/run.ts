/** Runs the application of one worktree until it stops. */
import { once } from 'node:events';
import process from 'node:process';
import type pg from 'pg';
import {
  claimDatabase,
  dropDatabasesOfRemoved,
  migrationUrl,
  withSetupLock,
  type serverOf,
} from './postgres.ts';
import {
  forkSource,
  seconds,
  type Application,
  type Environment,
} from './processes.ts';
import { account, serverEnvironment } from './settings.ts';
import {
  databaseOf,
  DevError,
  originOf,
  stateOf,
  type Command,
  type Registration,
} from './worktree.ts';

const purposes: Record<Command, readonly string[]> = {
  dev: [
    'This is the application from source with hot reload. An edit of a component',
    'keeps the state of the page, and an edit of the server starts it again.',
    'For a result that depends on the build, for example the service worker, offline',
    'start, the bundle or the security headers, use "pnpm preview".',
  ],
  preview: [
    'This is the built application, as users get it. It does not follow an edit: stop',
    'it and run it again. For work that does not depend on the build, use "pnpm dev".',
  ],
};

type Start = (
  registration: Registration,
  environment: Environment,
  stopping: AbortSignal,
) => Promise<Application | null>;

// Each command loads its own modules only, because Vite takes much memory.
const start: Record<Command, Start> = {
  dev: async (registration, environment) =>
    (await import('./source.ts')).startSource(registration, environment),
  preview: async (...options) =>
    (await import('./built.ts')).startBuilt(...options),
};

/** Starts the application. Resolves after a signal stopped all of it. */
export async function run(
  client: pg.Client,
  postgres: ReturnType<typeof serverOf>,
  worktree: string,
  command: Command,
): Promise<void> {
  const stopping = new AbortController();
  const stopped = once(stopping.signal, 'abort');
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => stopping.abort());
  client.on('error', () => {
    process.stderr.write('PostgreSQL closed the connection.\n');
    process.exitCode = 1;
    stopping.abort();
  });

  const { registration, environment } = await withSetupLock(
    client,
    async () => {
      await dropDatabasesOfRemoved(client);
      const claimed = await claimDatabase(client, postgres, worktree);
      const settings = serverEnvironment(postgres, claimed, command);
      const preparation = forkSource(
        'prepare.ts',
        [migrationUrl(postgres, databaseOf(worktree))],
        settings,
      );
      await once(preparation, 'exit');
      if (preparation.exitCode !== 0)
        throw new DevError('The database of this worktree is not ready.');
      return { registration: claimed, environment: settings };
    },
  );
  if (stopping.signal.aborted) return;
  const application = await start[command](
    registration,
    environment,
    stopping.signal,
  );
  if (application === null) return;
  const ready = await Promise.race([
    application.ready,
    stopped.then(() => null),
  ]);
  const address = originOf(registration, command);
  if (ready !== null)
    process.stdout.write(
      [
        '',
        ready
          ? `Tidy Notebook is ready in ${seconds(0)}: ${address}`
          : `The server did not start. The address is ${address}`,
        `Sign in with ${account.email} and the password ${account.password}`,
        '',
        ...purposes[command],
        `Database: ${databaseOf(worktree)}. Files: ${stateOf(worktree)}`,
        'Stop it with Ctrl+C or "pnpm dev stop".',
        '',
        '',
      ].join('\n'),
    );
  await stopped;
  await application.close();
}
