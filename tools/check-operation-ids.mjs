import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { record, root } from './workspace.mjs';

const contractPath = 'packages/api-contract/src/generated/openapi.json';
const retiredPath = 'tools/retired-operation-ids.json';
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
  const byAddress = new Map();
  for (const [path, item] of Object.entries(record(record(document).paths))) {
    const methods = record(item);
    for (const method of httpMethods) {
      const { operationId } = record(methods[method]);
      if (typeof operationId === 'string')
        byAddress.set(`${method.toUpperCase()} ${path}`, operationId);
    }
  }
  if (byAddress.size === 0)
    throw new Error('The contract has no operation IDs.');
  return byAddress;
}

/** @param {unknown} document */
function retiredIds(document) {
  if (!Array.isArray(document))
    throw new Error('The retired operation ID list is invalid.');
  /** @type {Set<string>} */
  const ids = new Set();
  for (const id of document) {
    if (typeof id !== 'string' || id.length === 0 || ids.has(id))
      throw new Error(
        'The retired operation ID list has an invalid or duplicate ID.',
      );
    ids.add(id);
  }
  return ids;
}

/** @param {unknown} previous @param {unknown} current
 * @param {unknown} previousRetired @param {unknown} currentRetired */
export function operationIdFailures(
  previous,
  current,
  previousRetired,
  currentRetired,
) {
  const old = operationIds(previous);
  const active = operationIds(current);
  const retired = retiredIds(currentRetired);
  const oldAddressById = new Map(
    Array.from(old, ([address, id]) => [id, address]),
  );
  const failures = [];
  for (const [address, id] of active) {
    const previousId = old.get(address);
    if (previousId !== undefined && previousId !== id)
      failures.push(`${address} changed operation ID ${previousId} to ${id}.`);
    const previousAddress = oldAddressById.get(id);
    if (previousAddress !== undefined && previousAddress !== address)
      failures.push(
        `${address} uses operation ID ${id} from ${previousAddress}.`,
      );
    if (retired.has(id))
      failures.push(`${address} uses retired operation ID ${id}.`);
  }
  for (const [address, id] of old)
    if (!active.has(address) && !retired.has(id))
      failures.push(`Add the removed operation ID ${id} to ${retiredPath}.`);
  for (const id of retiredIds(previousRetired))
    if (!retired.has(id))
      failures.push(`Keep retired operation ID ${id} in ${retiredPath}.`);
  return failures;
}

if (import.meta.main) {
  const base = process.argv[2];
  if (!base || process.argv.length !== 3)
    throw new Error('Specify the main base commit.');
  /** @param {string[]} args */
  const git = (args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    });
  const revision = git([
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${base}^{commit}`,
  ]).trim();
  /** @type {unknown} */
  const previous = JSON.parse(git(['show', `${revision}:${contractPath}`]));
  /** @type {unknown} */
  const current = JSON.parse(readFileSync(join(root, contractPath), 'utf8'));
  const hasRetiredList =
    git(['ls-tree', '--name-only', revision, '--', retiredPath]).trim() ===
    retiredPath;
  /** @type {unknown} */
  const previousRetired = hasRetiredList
    ? JSON.parse(git(['show', `${revision}:${retiredPath}`]))
    : [];
  /** @type {unknown} */
  const currentRetired = JSON.parse(
    readFileSync(join(root, retiredPath), 'utf8'),
  );
  const failures = operationIdFailures(
    previous,
    current,
    previousRetired,
    currentRetired,
  );
  if (failures.length > 0) {
    process.stderr.write(`${failures.join('\n')}\n`);
    process.exitCode = 1;
  }
}
