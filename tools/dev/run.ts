/** Runs the server and the web application of one worktree until it stops. */
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { globSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { startWebServer } from '../../apps/web/dev-server.ts';
import {
  claimDatabase,
  migrationUrl,
  withSetupLock,
  type serverOf,
} from './postgres.ts';
import { account, serverEnvironment } from './settings.ts';
import { databaseOf, DevError, originOf, stateOf } from './worktree.ts';

const stopDeadlineMs = 5_000;

function forkSource(
  file: string,
  args: readonly string[],
  environment: Record<string, string | undefined>,
): ChildProcess {
  return fork(fileURLToPath(new URL(file, import.meta.url)), args, {
    env: environment,
    execArgv: ['--conditions=source', '--enable-source-maps'],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
}

async function end(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const forced = setTimeout(() => child.kill('SIGKILL'), stopDeadlineMs);
  await exited;
  clearTimeout(forced);
}

/** The server process. It starts again after a change of a file it loaded. */
class SourceServer {
  readonly files = new Set<string>();
  #child: ChildProcess | undefined;
  #settled = Promise.withResolvers<void>();
  #starting = true;
  #restarting = false;
  #changed = false;
  #closed = false;
  readonly #environment: Record<string, string | undefined>;

  constructor(environment: Record<string, string | undefined>) {
    this.#environment = environment;
  }

  /** Resolves when the running server listens, or when it failed to start. */
  settled(): Promise<void> {
    return this.#settled.promise;
  }

  #settle(): void {
    this.#starting = false;
    this.#settled.resolve();
  }

  async start(): Promise<boolean> {
    const child = forkSource('server.ts', [], this.#environment);
    this.#child = child;
    let ready = false;
    child.on('message', (message: { loaded?: string; ready?: true }) => {
      if (message.loaded !== undefined)
        this.files.add(fileURLToPath(message.loaded));
      if (message.ready === true) {
        ready = true;
        this.#settle();
      }
    });
    child.once('exit', () => {
      // A restart ends this process, and requests then wait for the next one.
      if (this.#restarting || this.#closed) return;
      this.#settle();
      process.stderr.write(
        'The server stopped. The next change of its source starts it again.\n',
      );
    });
    await this.settled();
    return ready;
  }

  async restart(): Promise<void> {
    this.#changed = true;
    if (this.#restarting || this.#closed) return;
    this.#restarting = true;
    // Requests that wait already must wait for the next process too.
    if (!this.#starting) this.#settled = Promise.withResolvers();
    this.#starting = true;
    while (this.#changed) {
      this.#changed = false;
      if (this.#child !== undefined) await end(this.#child);
    }
    this.#restarting = false;
    if (this.#closed) return;
    const started = performance.now();
    if (await this.start())
      process.stdout.write(
        `The server started again in ${seconds(started)} after a change.\n`,
      );
  }

  async close(): Promise<void> {
    this.#closed = true;
    if (this.#child !== undefined) await end(this.#child);
  }
}

/** The time since a moment. Zero is the start of this process. */
function seconds(since: number): string {
  return `${((performance.now() - since) / 1_000).toFixed(1)} s`;
}

/** Starts the application. Resolves after a signal stopped all of it. */
export async function run(
  client: pg.Client,
  postgres: ReturnType<typeof serverOf>,
  worktree: string,
): Promise<void> {
  const stopped = Promise.withResolvers<void>();
  process.on('SIGINT', () => stopped.resolve());
  process.on('SIGTERM', () => stopped.resolve());
  process.on('SIGHUP', () => stopped.resolve());
  client.on('error', () => {
    process.stderr.write('PostgreSQL closed the connection.\n');
    process.exitCode = 1;
    stopped.resolve();
  });

  const { registration, environment } = await withSetupLock(
    client,
    async () => {
      const claimed = await claimDatabase(client, worktree);
      const settings = serverEnvironment(postgres, claimed);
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

  const server = new SourceServer(environment);
  const web = await startWebServer({
    host: '127.0.0.1',
    port: registration.port,
    server: `http://127.0.0.1:${String(registration.port + 1)}`,
    serverReady: () => server.settled(),
    folders: globSync(['packages/*/src', 'apps/server/src'], {
      cwd: worktree,
    }).map((folder) => join(worktree, folder)),
    onChange: (file) => {
      if (server.files.has(file)) void server.restart();
    },
  });
  const ready = await Promise.race([
    server.start(),
    stopped.promise.then(() => null),
  ]);
  const address = originOf(registration);
  if (ready !== null)
    process.stdout.write(
      [
        '',
        ready
          ? `Tidy Notebook is ready in ${seconds(0)}: ${address}`
          : `The server did not start. The address is ${address}`,
        `Sign in with ${account.email} and the password ${account.password}`,
        '',
        'This is the application from source with hot reload. An edit of a component',
        'keeps the state of the page, and an edit of the server starts it again.',
        `Database: ${databaseOf(worktree)}. Files: ${stateOf(worktree)}`,
        'Stop it with Ctrl+C or "pnpm dev stop".',
        '',
        '',
      ].join('\n'),
    );
  await stopped.promise;
  await Promise.all([server.close(), web.close()]);
}
