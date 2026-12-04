import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { record, root } from './workspace.mjs';

const contractPath = 'packages/api-contract/src/generated/openapi.json';
const httpMethods = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
];

/** @param {unknown} document */
function operationIds(document) {
  /** @type {Map<string, string>} */
  const byOperation = new Map();
  for (const [path, item] of Object.entries(record(record(document).paths))) {
    const methods = record(item);
    for (const method of httpMethods) {
      const { operationId } = record(methods[method]);
      if (typeof operationId !== 'string') continue;
      byOperation.set(`${method.toUpperCase()} ${path}`, operationId);
    }
  }
  if (byOperation.size === 0)
    throw new Error('The contract has no operation IDs.');
  return byOperation;
}

/** @param {unknown} previous @param {unknown} current */
export function operationIdFailures(previous, current) {
  const old = operationIds(previous);
  const oldAddressById = new Map(
    Array.from(old, ([address, id]) => [id, address]),
  );
  const failures = [];
  for (const [address, id] of operationIds(current)) {
    const previousId = old.get(address);
    if (previousId !== undefined && previousId !== id)
      failures.push(`${address} changed operation ID ${previousId} to ${id}.`);
    const previousAddress = oldAddressById.get(id);
    if (previousAddress !== undefined && previousAddress !== address)
      failures.push(
        `${address} uses operation ID ${id} from ${previousAddress}.`,
      );
  }
  return failures;
}

if (import.meta.main) {
  const base = process.argv[2];
  if (!base || process.argv.length !== 3)
    throw new Error('Specify the main base commit.');
  const options = { cwd: root, encoding: 'utf8' };
  const revision = execFileSync(
    'git',
    ['rev-parse', '--verify', '--end-of-options', `${base}^{commit}`],
    options,
  ).trim();
  const previous = execFileSync(
    'git',
    ['show', `${revision}:${contractPath}`],
    options,
  );
  const current = readFileSync(join(root, contractPath), 'utf8');
  const failures = operationIdFailures(
    JSON.parse(previous),
    JSON.parse(current),
  );
  if (failures.length > 0) {
    process.stderr.write(`${failures.join('\n')}\n`);
    process.exitCode = 1;
  }
}
