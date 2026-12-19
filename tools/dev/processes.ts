/** The child processes of `pnpm dev` and `pnpm preview`. */
import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const stopDeadlineMs = 5_000;

export type Environment = Record<string, string | undefined>;

/** Runs a module of this folder from source. */
export function forkSource(
  file: string,
  args: readonly string[],
  environment: Environment,
): ChildProcess {
  return fork(fileURLToPath(new URL(file, import.meta.url)), args, {
    env: environment,
    execArgv: ['--conditions=source', '--enable-source-maps'],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
}

export async function end(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  const forced = setTimeout(() => child.kill('SIGKILL'), stopDeadlineMs);
  await exited;
  clearTimeout(forced);
}

/** The time since a moment. Zero is the start of this process. */
export function seconds(since: number): string {
  return `${((performance.now() - since) / 1_000).toFixed(1)} s`;
}

/** An application that `run` started. */
export type Application = {
  /** Settles when its server answers, or with `false` when it did not start. */
  readonly ready: Promise<boolean>;
  close(): Promise<void>;
};
