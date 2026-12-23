import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { checkDataAt, readJson, record, root } from '../workspace.mjs';

const snapshot = 'tools/checks/mcp-tool-contract-changes.json';
const retired = 'tools/checks/retired-mcp-tools.json';
const firstRelease = 'v0.34.0';
const firstSnapshot = `tools/checks/fixtures/mcp-${firstRelease}.json`;
const stableTag = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

/** @param {string[]} args */
function git(args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 25_000,
  });
}

/** @param {boolean} fetchRelease */
function latestRelease(fetchRelease) {
  const tags = fetchRelease
    ? git([
        'ls-remote',
        '--tags',
        '--refs',
        '--sort=-version:refname',
        'origin',
      ])
        .split('\n')
        .map((line) => line.split('\t')[1]?.replace(/^refs\/tags\//, ''))
    : git(['tag', '--list', '--sort=-version:refname']).split('\n');
  const tag = tags.find((tag) => tag !== undefined && stableTag.test(tag));
  assert.ok(tag, 'Fetch the stable release tags before checking MCP tools.');
  if (fetchRelease && tag !== firstRelease) {
    const ref = `refs/tags/${tag}`;
    git(['fetch', '--depth=1', '--no-tags', 'origin', `${ref}:${ref}`]);
  }
  return tag;
}

/** @param {unknown} document */
function retiredNames(document) {
  assert.ok(
    Array.isArray(document) &&
      document.every((name) => typeof name === 'string'),
    `${retired} must be a list of tool names.`,
  );
  return new Set(document);
}

/** @param {Record<string, unknown>} tools @param {ReadonlySet<string>} names */
function withoutTools(tools, names) {
  return Object.fromEntries(
    Object.entries(tools).filter(([name]) => !names.has(name)),
  );
}

/** @param {string} revision */
function recordedContract(revision) {
  const baseline = checkDataAt(revision, firstSnapshot);
  assert.ok(baseline, `${revision} has no ${firstSnapshot}.`);
  return withoutTools(
    { ...record(baseline), ...record(checkDataAt(revision, snapshot)) },
    retiredNames(checkDataAt(revision, retired) ?? []),
  );
}

function currentContract() {
  // The root type check runs before the server package is built.
  const output = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `import { createMcpTools } from '@tidynotebook/server';
    process.stdout.write(JSON.stringify(createMcpTools()));`,
    ],
    { cwd: root, encoding: 'utf8', timeout: 25_000 },
  );
  /** @type {unknown} */
  const tools = JSON.parse(output);
  assert.ok(Array.isArray(tools) && tools.length > 0);
  return Object.fromEntries(
    tools.map((tool) => {
      const { definition, scope, alternativeReadScope } = record(tool);
      const { name, inputSchema, outputSchema } = record(definition);
      assert.ok(
        typeof name === 'string' &&
          typeof scope === 'string' &&
          inputSchema &&
          outputSchema,
      );
      return [
        name,
        {
          scope,
          ...(alternativeReadScope === undefined
            ? {}
            : { alternativeReadScope }),
          inputSchema,
          outputSchema,
        },
      ];
    }),
  );
}

/**
 * The alternatives of a schema, with each group of alternatives inside it in
 * its place. The object types of a tool input exclude each other, so the
 * groups change no result.
 * @param {unknown} schemas
 * @returns {unknown}
 */
function flatAlternatives(schemas) {
  if (!Array.isArray(schemas)) return schemas;
  return schemas.flatMap((schema) => {
    const { type, oneOf, ...rules } = record(schema);
    return type === 'object' &&
      Array.isArray(oneOf) &&
      Object.keys(rules).length === 0
      ? flatAlternatives(oneOf)
      : [schema];
  });
}

/**
 * @param {unknown} schema
 * @returns {Record<string, unknown>}
 */
function withFlatAlternatives(schema) {
  const { oneOf, ...rules } = record(schema);
  return oneOf === undefined
    ? rules
    : { ...rules, oneOf: flatAlternatives(oneOf) };
}

/**
 * Keep released fields and validation rules. Output schemas can allow extra
 * properties and turn exclusive alternatives into inclusive alternatives.
 * @param {unknown} before
 * @param {unknown} after
 * @param {'inputSchema' | 'outputSchema'} direction
 * @param {string} path
 * @param {string[]} errors
 */
function checkSchema(before, after, direction, path, errors) {
  if (isDeepStrictEqual(before, after)) return;
  const {
    properties: oldProperties,
    items: oldItems,
    additionalProperties: oldAdditional,
    ...oldRules
  } = withFlatAlternatives(before);
  const { properties, items, additionalProperties, ...rules } =
    withFlatAlternatives(after);
  const output = direction === 'outputSchema';
  if (output) {
    if (
      oldRules.oneOf !== undefined &&
      oldRules.anyOf === undefined &&
      rules.oneOf === undefined
    ) {
      oldRules.anyOf = oldRules.oneOf;
      delete oldRules.oneOf;
    }
    for (const keyword of ['anyOf', 'allOf']) {
      const oldAlternatives = oldRules[keyword];
      const alternatives = rules[keyword];
      if (
        !Array.isArray(oldAlternatives) ||
        !Array.isArray(alternatives) ||
        oldAlternatives.length !== alternatives.length
      )
        continue;
      oldAlternatives.forEach((schema, index) => {
        checkSchema(
          schema,
          alternatives[index],
          direction,
          `${path}.${keyword}[${index}]`,
          errors,
        );
      });
      delete oldRules[keyword];
      delete rules[keyword];
    }
  }
  const allowsExtras =
    additionalProperties === undefined || additionalProperties === true;
  if (
    (!isDeepStrictEqual(oldAdditional, additionalProperties) &&
      !(output && allowsExtras)) ||
    !isDeepStrictEqual(oldRules, rules) ||
    (oldProperties === undefined) !== (properties === undefined) ||
    (oldItems === undefined) !== (items === undefined) ||
    !before ||
    typeof before !== 'object' ||
    !after ||
    typeof after !== 'object'
  ) {
    errors.push(`${path} changed its schema rules.`);
    return;
  }

  const oldFields = record(oldProperties);
  const fields = record(properties);
  for (const [key, field] of Object.entries(oldFields)) {
    const fieldPath = `${path}.${key}`;
    if (Object.hasOwn(fields, key)) {
      checkSchema(field, fields[key], direction, fieldPath, errors);
      continue;
    }
    errors.push(`${fieldPath} was removed.`);
  }
  for (const key of Object.keys(fields)) {
    if (Object.hasOwn(oldFields, key)) continue;
    if (output && oldAdditional !== true && oldAdditional !== undefined)
      errors.push(`${path}.${key} is new and the released output rejects it.`);
    if (!output && oldAdditional !== false)
      errors.push(`${path}.${key} is new and may restrict released inputs.`);
  }
  if (oldItems !== undefined)
    checkSchema(oldItems, items, direction, `${path}.items`, errors);
}

/**
 * @param {Record<string, unknown>} released
 * @param {Record<string, unknown>} current
 * @param {ReadonlySet<string>} [retiredTools] The names that left the list on
 *   purpose. The server still answers a call to each one with a refusal.
 */
export function checkToolContract(released, current, retiredTools = new Set()) {
  /** @type {string[]} */
  const errors = [];
  for (const name of retiredTools)
    if (Object.hasOwn(current, name))
      errors.push(`${name} uses the name of a retired tool.`);
  for (const [name, oldTool] of Object.entries(released)) {
    if (retiredTools.has(name)) continue;
    if (!Object.hasOwn(current, name)) {
      errors.push(`${name} was removed.`);
      continue;
    }
    const oldEntry = record(oldTool);
    const entry = record(current[name]);
    if (
      oldEntry.scope !== entry.scope ||
      oldEntry.alternativeReadScope !== entry.alternativeReadScope
    )
      errors.push(`${name} changed its access scopes.`);
    for (const direction of /** @type {const} */ ([
      'inputSchema',
      'outputSchema',
    ]))
      checkSchema(
        oldEntry[direction],
        entry[direction],
        direction,
        `${name}.${direction}`,
        errors,
      );
  }
  return errors;
}

/**
 * @param {string} base
 * @param {Record<string, unknown>} before
 * @param {Record<string, unknown>} after
 * @param {ReadonlySet<string>} names
 */
function requireContract(base, before, after, names) {
  const errors = checkToolContract(before, after, names);
  assert.equal(
    errors.length,
    0,
    `MCP tools must keep the contract from ${base}. Use a new name for a breaking change.\n${errors.join('\n')}`,
  );
  process.stdout.write(`MCP tool contracts are compatible with ${base}.\n`);
}

const [action, base] = process.argv.slice(2);
if (import.meta.main && action === 'since') {
  // Hosted servers run main, so a client can know a tool before its release.
  assert.ok(base, 'Specify the main base commit.');
  requireContract(
    base,
    recordedContract(base),
    recordedContract('HEAD'),
    retiredNames(checkDataAt('HEAD', retired) ?? []),
  );
} else if (import.meta.main) {
  const contract = currentContract();
  const names = retiredNames(
    JSON.parse(await readFile(join(root, retired), 'utf8')),
  );
  const baseline = withoutTools(
    record(await readJson(join(root, firstSnapshot))),
    names,
  );
  if (action === 'snapshot') {
    const changes = Object.fromEntries(
      Object.entries(contract).filter(
        ([name, tool]) => !isDeepStrictEqual(baseline[name], tool),
      ),
    );
    process.stdout.write(`${JSON.stringify(changes, null, 2)}\n`);
  } else {
    const tag = latestRelease(process.argv.includes('--fetch-release'));
    requireContract(
      tag,
      tag === firstRelease ? baseline : recordedContract(tag),
      contract,
      names,
    );
    const changes = await readJson(join(root, snapshot)).catch((error) => {
      if (record(error).code === 'ENOENT') return {};
      throw error;
    });
    assert.ok(
      isDeepStrictEqual({ ...baseline, ...changes }, contract),
      `Regenerate ${snapshot} with node tools/checks/check-mcp-contract.mjs snapshot.`,
    );
  }
}
