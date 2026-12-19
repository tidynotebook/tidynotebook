/** The application as users get it: the production build, and its server. */
import { fork, spawn } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  end,
  seconds,
  type Application,
  type Environment,
} from './processes.ts';
import { DevError, previewPortOf, type Registration } from './worktree.ts';

/** Builds the packages, the server and the web application. */
async function build(worktree: string, stopping: AbortSignal): Promise<void> {
  const started = performance.now();
  process.stdout.write('Building the application.\n');
  // A process group of its own, so a stop ends the compilers too.
  const builder = spawn(
    'pnpm exec tsc -b tsconfig.build.json && pnpm --filter @tidynotebook/web build',
    { cwd: worktree, detached: true, shell: true },
  );
  let output = '';
  for (const stream of [builder.stdout, builder.stderr])
    stream.setEncoding('utf8').on('data', (text: string) => (output += text));
  const stop = (): void => {
    if (builder.pid !== undefined) process.kill(-builder.pid, 'SIGTERM');
  };
  stopping.addEventListener('abort', stop);
  const { promise, resolve } = Promise.withResolvers<number | null>();
  builder.once('close', resolve);
  const code = await promise;
  stopping.removeEventListener('abort', stop);
  if (stopping.aborted) return;
  if (code !== 0) throw new DevError(`${output}\nThe build failed.`);
  process.stdout.write(`Built in ${seconds(started)}.\n`);
}

/** Runs the entry point of an installation on the built files. Gives `null`
 * when a signal stopped the build. */
export async function startBuilt(
  registration: Registration,
  environment: Environment,
  stopping: AbortController,
): Promise<Application | null> {
  await build(registration.worktree, stopping.signal);
  if (stopping.signal.aborted) return null;
  const server = fork(join(registration.worktree, 'apps/server/dist/main.js'), {
    env: { ...environment, NODE_ENV: 'production' },
    execArgv: [
      '--import',
      fileURLToPath(new URL('end-with-parent.ts', import.meta.url)),
    ],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  server.once('exit', () => {
    if (stopping.signal.aborted) return;
    process.stderr.write('The server stopped.\n');
    process.exitCode = 1;
    stopping.abort();
  });
  const ready = async (): Promise<boolean> => {
    while (server.exitCode === null && server.signalCode === null) {
      const answer = await fetch(
        `http://127.0.0.1:${String(previewPortOf(registration))}/ready`,
      ).catch(() => null);
      if (answer?.ok === true) return true;
      await delay(50);
    }
    return false;
  };
  return { ready: ready(), close: () => end(server) };
}
