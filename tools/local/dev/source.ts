/** The application from source: the server, and Vite in front of it. */
import type { ChildProcess } from 'node:child_process';
import { globSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { startWebServer } from '../../../apps/web/dev-server.ts';
import {
  end,
  forkSource,
  seconds,
  type Application,
  type Environment,
} from './processes.ts';
import { serverPortOf, type Registration } from './worktree.ts';

/** The server process. It starts again after a change of a file it loaded. */
class SourceServer {
  readonly files = new Set<string>();
  #child: ChildProcess | undefined;
  #settled = Promise.withResolvers<void>();
  #starting = true;
  #restarting = false;
  #changed = false;
  #closed = false;
  readonly #environment: Environment;

  constructor(environment: Environment) {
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

export async function startSource(
  registration: Registration,
  environment: Environment,
): Promise<Application> {
  const { worktree, port } = registration;
  const server = new SourceServer(environment);
  const web = await startWebServer({
    host: '127.0.0.1',
    port,
    server: `http://127.0.0.1:${String(serverPortOf(registration))}`,
    serverReady: () => server.settled(),
    folders: globSync(['packages/*/src', 'apps/server/src'], {
      cwd: worktree,
    }).map((folder) => join(worktree, folder)),
    onChange: (file) => {
      if (server.files.has(file)) void server.restart();
    },
  });
  return {
    ready: server.start(),
    async close() {
      await Promise.all([server.close(), web.close()]);
    },
  };
}
