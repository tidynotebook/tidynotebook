/**
 * Production server entry point.
 *
 * It starts the Fastify server on the configured socket with validated
 * configuration, and it gives the stop signals to the drain. The steps of the
 * start and of the stop live in `lifecycle.ts`, which owns no signal and no
 * exit, so a test drives them.
 */
import process from 'node:process';
import { adoptLegacyEnvironment } from '@tidynotebook/core';
import { processConnectionLimit } from '@tidynotebook/storage-server';
import { createApp, type AppOptions } from './app.ts';
import { listenOperator } from './operator-listener.ts';
import { startStallWatch } from './stall-watch.ts';
import { telemetry } from './telemetry.ts';
import {
  loadLegalTexts,
  loadProtectedEnvironment,
  loadServerConfig,
  startFailureMessage,
} from './config.ts';
import type { DrainEvent, StartEvent } from './lifecycle.ts';
import {
  createDrain,
  createServiceLifecycle,
  startListener,
} from './lifecycle.ts';

/**
 * Writes one step of the stop where the operator reads it.
 *
 * A failed stop also sets the exit code, so the process states the same result
 * that the message states. No message carries a failure object, because the
 * operator can act on the step alone.
 */
function reportStop(event: DrainEvent): void {
  switch (event.step) {
    case 'started':
      process.stdout.write(
        `Tidy Notebook: received ${event.signal}. The server reports that it is not ready. It then completes the open requests and stops.\n`,
      );
      return;
    case 'repeated':
      process.stdout.write(
        `Tidy Notebook: received ${event.signal} again. The server is already stopping. Send SIGKILL to end it at once.\n`,
      );
      return;
    case 'stopped':
      process.stdout.write('Tidy Notebook: the server stopped.\n');
      return;
    case 'failed':
      process.exitCode = 1;
      process.stderr.write('Tidy Notebook: the server did not stop cleanly.\n');
      return;
    case 'forced':
      process.stderr.write(
        'Tidy Notebook: a request did not complete inside the stop deadline. The server ends now.\n',
      );
      return;
  }
}

/**
 * Writes the result of the start where the operator reads it.
 *
 * The listening line names the socket and the public origin, because the two
 * are different addresses and an operator behind a proxy reads both. A start
 * that fails names the two values that decide the socket, which is what the
 * operator can act on.
 */
function reportStart(
  event: StartEvent,
  listen: { readonly host: string; readonly port: number },
  origin: string,
  operatorListen: { readonly host: string; readonly port: number } | null,
): void {
  if (event.step === 'listening') {
    process.stdout.write(
      `Tidy Notebook: listening on ${listen.host}:${String(listen.port)} (origin: ${origin})\n`,
    );
    if (operatorListen !== null)
      process.stdout.write(
        `Tidy Notebook: operator API on ${operatorListen.host}:${String(operatorListen.port)}\n`,
      );
    process.stdout.write(
      `Tidy Notebook: this process opens at most ${String(processConnectionLimit)} PostgreSQL connections\n`,
    );
    return;
  }
  process.stderr.write(
    'Tidy Notebook: the server cannot use the configured listening address. Check TIDYNOTEBOOK_HOST, TIDYNOTEBOOK_PORT and TIDYNOTEBOOK_OPERATOR_PORT, and check that no other process holds that port.\n',
  );
}

/**
 * Starts the HTTP server and gives the stop signals to the drain.
 *
 * `options` is the part of the composition that the caller decides. The
 * development server passes it, because Vite serves the web application there.
 */
export async function main(
  options: Pick<AppOptions, 'webDist'> = {},
): Promise<void> {
  adoptLegacyEnvironment(process.env, (line) => process.stderr.write(line));
  let config;
  let legalTexts;
  try {
    // Every secret, from its variable or from its file, is read here, so a
    // secret that cannot be used stops the start before any connection.
    config = loadServerConfig(await loadProtectedEnvironment(process.env));
    // The legal documents are part of the configuration: a file that cannot
    // be read, or a template with a blank left, stops the start here.
    legalTexts = await loadLegalTexts(config);
  } catch (error) {
    process.stderr.write(
      startFailureMessage(
        error,
        'the configuration could not be read. Check that every TIDYNOTEBOOK_ value is set and that each file a _FILE value names exists and can be read.',
      ),
    );
    process.exit(1);
  }

  // The readiness answer reads this state, so the state is built before the
  // application and it reaches the handlers through the composition.
  const lifecycle = createServiceLifecycle();

  let app;
  try {
    app = await createApp(config, { ...options, lifecycle, legalTexts });
  } catch (error) {
    // The composition finds some configuration errors itself, such as the
    // start check of the registration policy, and each one names its variable.
    // Any other failure here is a database that refuses a connection, a storage
    // directory that cannot be written, or a mail transport that will not
    // build. Each one arrives as the message of a driver, which carries a code
    // and sometimes a stack, so the operator reads the one sentence that states
    // where to look instead.
    process.stderr.write(
      startFailureMessage(
        error,
        'the server could not start. Check that the database accepts connections, that TIDYNOTEBOOK_STORAGE_ROOT exists and can be written, that the object store answers, and that the mail settings are complete.',
      ),
    );
    process.exit(1);
  }

  // One drain serves every stop signal. The first signal starts it, a later
  // signal joins it, and the deadline is the one escape hatch. Closing the
  // Fastify instance stops the listener, completes the open requests, and then
  // runs the close hooks that end the cleanup timer, the two identity pools,
  // the attachment store, and the content store.
  // The telemetry adapter closes after the server, so the faults of the last
  // requests still leave, and its deadline keeps a stalled endpoint from
  // holding the process.
  const closeAll = async (): Promise<void> => {
    try {
      await app.close();
    } finally {
      await telemetry().close();
    }
  };
  const drain = createDrain({
    lifecycle,
    close: closeAll,
    gracePeriodMs: config.shutdown.gracePeriodMs,
    deadlineMs: config.shutdown.deadlineMs,
    report: reportStop,
    forceExit: (code) => process.exit(code),
  });

  process.on('SIGTERM', () => void drain('SIGTERM'));
  process.on('SIGINT', () => void drain('SIGINT'));

  // A listen that fails closes the pools and the stores that the composition
  // already opened, so the process ends them instead of dropping them.
  await startListener({
    listen: async () => {
      // The platform probes the public port, so it is open only after the
      // operator port is.
      await app.ready();
      await listenOperator(app);
      await app.listen(config.listen);
    },
    close: closeAll,
    report: (event) => {
      reportStart(event, config.listen, config.origin, config.operatorListen);
      if (event.step === 'listening')
        startStallWatch({
          limitMs: config.stallLimitMs,
          silent: config.logLevel === 'silent',
        });
    },
    exit: (code) => process.exit(code),
  });
}

if (import.meta.main) {
  void main();
}
