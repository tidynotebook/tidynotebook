/** Enforces the compressed JavaScript budget of the built first screen. */
import { gzipSync } from 'node:zlib';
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
  withinFirstScreenBudget,
} from './bundle-policy.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dist = resolve(root, 'apps/web/dist/web');
// Keep the existing first-screen measurement and compression unchanged.
const ceilingBytes = firstScreenCeilingBytes;
const budgetBytes = firstScreenBudgetBytes;
/** @param {readonly string[]} chunks */
async function measure(chunks) {
  const scripts = await firstScreenScripts(dist, [], chunks);
  const files = scripts.map((script) => ({
    file: script.file,
    gzipBytes: gzipSync(script.bytes, { level: 9 }).byteLength,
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
