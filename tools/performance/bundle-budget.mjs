/** Enforces the compressed JavaScript budget of the built first screen. */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  firstScreenScripts,
  firstScreenChunks,
  tasksScreenChunks,
} from './first-route.ts';
import {
  firstScreenCeilingBytes,
  firstScreenBudgetBytes,
  firstScreenGzipBytes,
  withinFirstScreenBudget,
} from './bundle-policy.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = resolve(root, 'apps/web/dist/web');
const ceilingBytes = firstScreenCeilingBytes;
const budgetBytes = firstScreenBudgetBytes;
/** @param {readonly string[]} chunks */
async function measure(chunks) {
  const scripts = await firstScreenScripts(dist, [], chunks);
  const files = scripts.map((script) => ({
    file: script.file,
    gzipBytes: firstScreenGzipBytes(script.bytes),
  }));
  return {
    files,
    gzipBytes: files.reduce((sum, file) => sum + file.gzipBytes, 0),
  };
}
const notes = await measure(firstScreenChunks);
const tasks = await measure(tasksScreenChunks);
const gzipBytes = Math.max(notes.gzipBytes, tasks.gzipBytes);
const report = {
  environment: {
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
  },
  sample: 'JavaScript of each start page and the chunks it imports',
  notes,
  tasks,
  gzipBytes,
  budgetBytes,
  ceilingBytes,
  status: withinFirstScreenBudget(gzipBytes) ? 'pass' : 'fail',
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
if (report.status === 'fail') process.exitCode = 1;
