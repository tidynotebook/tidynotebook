/**
 * Gives each thread of the image check the limits of its process.
 *
 * A thread that names its own Node options does not get the permissions of
 * its process. So every thread gets them here by name, and without the
 * permission to start another thread. The process loads this module first,
 * because the image library starts its threads while it loads.
 */
import { syncBuiltinESMExports } from 'node:module';
import threads from 'node:worker_threads';

const threadOptions = process.execArgv.filter(
  (option) =>
    option === '--permission' || option.startsWith('--allow-fs-read='),
);

threads.Worker = class extends threads.Worker {
  constructor(file: string | URL, options?: threads.WorkerOptions) {
    super(file, { ...options, execArgv: threadOptions });
  }
};
syncBuiltinESMExports();
