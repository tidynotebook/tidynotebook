/**
 * The boundary check of a workspace.
 *
 * It parses every source file rather than matching text, so an import cannot
 * hide behind an alias, a destructuring, or a computed member access, and it
 * refuses a module path that it cannot resolve statically. A repository gives
 * its package graph and its exceptions as data, and it can add its own rules
 * for an import or for a syntax node.
 */
import { builtinModules } from 'node:module';
import { readFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { parseSync } from 'oxc-parser';
import { filesIn, record, workspaces } from '../workspace.mjs';

/**
 * @typedef {object} ImportSite
 * @property {string} path The importing file, relative to the root.
 * @property {string} key The package of that file, without the scope.
 * @property {string} specifier
 * @property {string} dependency The package that the specifier names.
 * @property {string | null} target The path of a relative import.
 * @property {boolean} isTest
 * @property {boolean} isTypeOnly
 */

/**
 * @typedef {object} NodeSite
 * @property {string} path
 * @property {string} key The package of the file, or `''` for none.
 * @property {string} type
 * @property {Record<string, unknown>} node
 * @property {boolean} isTest
 */

/**
 * @typedef {object} BoundaryRules
 * @property {string} scope The scope of every workspace package.
 * @property {string[]} folders The folders that hold source files.
 * @property {Record<string, string[]>} allowed The workspace packages that
 *   each package may depend on.
 * @property {Record<string, string[]>} [entries] The public entries of a
 *   package beside `.`, such as `./static`.
 * @property {ReadonlySet<string>} portable The packages that run without
 *   Node, also through a package that they reach.
 * @property {string[]} [nodeOnly] The libraries that need Node. A name that
 *   ends with `/` is a scope.
 * @property {ReadonlySet<string>} [serverOnly] The workspace packages that
 *   need Node.
 * @property {ReadonlySet<string>} [buildFiles] The files that only the build
 *   runs, so they may use Node.
 * @property {[string, string][]} [libraryOwners] The libraries that one
 *   package alone may use.
 * @property {ReadonlySet<string>} [computedImports] The files that may import
 *   a computed path.
 * @property {string} [testData] The folder of test data that a test of each
 *   package may read.
 * @property {string[]} generated The folders of generated output, which owns
 *   its transport.
 * @property {(path: string, key: string) => 'free' | 'reference' | 'none'} transport
 *   How a file may use `fetch` and the other transports: freely, only pass
 *   one on, or not at all.
 * @property {string} transportPlace Where a transport belongs, for a message.
 * @property {(path: string, key: string, dependency: string) => boolean} [testTransport]
 *   True when a test file may import an HTTP library.
 * @property {(path: string, inSource: boolean) => boolean} testLocation True
 *   when a command runs a test file at this path.
 * @property {(item: { key: string; dependency: string; group: string }) => string | null} [manifestRule]
 * @property {(site: ImportSite) => (string | null)[]} [importRule]
 * @property {(site: NodeSite) => string | null} [nodeRule]
 * @property {() => string[]} [finish] Failures that need every file.
 */

// Recognized test files may use these modules. Production files may not.
const testModules = new Set([
  'node:test',
  'node:test/reporters',
  'node:assert',
  'node:assert/strict',
]);
const builtinNames = new Set(
  builtinModules.flatMap((name) => {
    const bare = name.replace(/^node:/, '');
    return [bare, bare.split('/')[0] ?? bare];
  }),
);
const httpLibraries = new Set([
  'axios',
  'ky',
  'got',
  'superagent',
  'node-fetch',
  'undici',
  '@hey-api/client-fetch',
]);
const transportNames = new Set([
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
]);
const dependencyGroups = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];

/** @param {string} specifier */
const packageName = (specifier) =>
  specifier.startsWith('@')
    ? specifier.split('/').slice(0, 2).join('/')
    : (specifier.split('/')[0] ?? specifier);
/** @param {string} specifier */
export const isNodeModule = (specifier) =>
  specifier.startsWith('node:') ||
  builtinNames.has(specifier) ||
  builtinNames.has(packageName(specifier));
/** @param {string} library @param {string} dependency */
const names = (library, dependency) =>
  library.endsWith('/')
    ? dependency.startsWith(library)
    : dependency === library;
// A recognized test file: `*.test.ts`, `*.test.tsx`, or `*.test.mjs` anywhere,
// plus every file in a `tests/` tree of the root.
/** @param {string} path @returns {boolean} */
const isTestPath = (path) =>
  /\.test\.(?:tsx?|mjs)$/.test(path) || path.startsWith('tests/');
/** @param {string} specifier @returns {boolean} */
const isTestSpecifier = (specifier) =>
  /(?:^|\/)[^/]*\.test\.(?:tsx?|mjs)$/.test(specifier) ||
  /(?:^|\/)tests\//.test(specifier);

// A TypeScript node that carries only type syntax. Everything below it is a
// type position. The listed nodes are value expressions that hold a type in one
// of their children, so the walk continues into them normally.
const typeValueNodes = new Set([
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
  'TSInstantiationExpression',
  'TSTypeAssertion',
  'TSImportEqualsDeclaration',
  'TSExternalModuleReference',
  'TSExportAssignment',
  'TSParameterProperty',
]);
/** @param {string} type @returns {boolean} */
const isTypeNode = (type) => type.startsWith('TS') && !typeValueNodes.has(type);

/**
 * @typedef {(
 *   node: Record<string, unknown>,
 *   parent: Record<string, unknown> | null,
 *   key: string,
 *   inType: boolean,
 * ) => void} Visitor
 */
/**
 * @param {unknown} value
 * @param {Visitor} visit
 * @param {Record<string, unknown> | null} [parent]
 * @param {string} [key]
 * @param {boolean} [inType]
 */
function walk(value, visit, parent = null, key = '', inType = false) {
  if (Array.isArray(value)) {
    for (const child of value) walk(child, visit, parent, key, inType);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const node = record(value);
  const type = typeof node.type === 'string' ? node.type : '';
  if (!type) {
    for (const [name, child] of Object.entries(node))
      walk(child, visit, parent, name, inType);
    return;
  }
  visit(node, parent, key, inType);
  const nested = inType || isTypeNode(type);
  for (const [name, child] of Object.entries(node))
    walk(child, visit, node, name, nested);
}

// A transport name in value position is a usable reference, so an alias such as
// `const send = fetch` is handwritten traffic too. A property key, a member
// property, a type position, an import or export name, and a declared name are
// not references to the global transport.
/**
 * @param {Record<string, unknown> | null} parent
 * @param {string} key
 * @param {boolean} inType
 * @returns {boolean}
 */
function isValueReference(parent, key, inType) {
  if (inType || parent === null) return false;
  const type = String(parent.type);
  const computed = parent.computed === true;
  if (type === 'MemberExpression' && key === 'property' && !computed)
    return false;
  if (
    ['Property', 'PropertyDefinition', 'MethodDefinition'].includes(type) &&
    key === 'key' &&
    !computed
  )
    return false;
  if (type.endsWith('Specifier')) return false;
  if (['id', 'params', 'label'].includes(key)) return false;
  // A call or new expression reports its own message below.
  if (['CallExpression', 'NewExpression'].includes(type) && key === 'callee')
    return false;
  return true;
}

/** The transport that a call or a construction names, or `''`. @param {Record<string, unknown>} node */
function calledTransport(node) {
  const target = record(node.callee);
  if (transportNames.has(String(target.name))) return String(target.name);
  const property = record(target.property);
  return target.type === 'MemberExpression' &&
    target.computed !== true &&
    property.type === 'Identifier' &&
    transportNames.has(String(property.name))
    ? String(property.name)
    : '';
}

/**
 * The transports that a node reads without a call.
 *
 * @param {Record<string, unknown>} node
 * @param {Record<string, unknown> | null} parent
 * @param {string} key
 * @param {boolean} inType
 * @returns {string[]}
 */
function readTransports(node, parent, key, inType) {
  // Destructuring renames a transport: `const { fetch: send } = globalThis`.
  // The pattern key is the reference. An object literal such as
  // `{ fetch: value }` stays accepted.
  if (node.type === 'ObjectPattern')
    return (Array.isArray(node.properties) ? node.properties : [])
      .map(record)
      .filter(
        (property) =>
          property.type === 'Property' && property.computed !== true,
      )
      .map((property) => record(property.key))
      .map((name) =>
        name.type === 'Identifier' ? String(name.name) : name.value,
      )
      .filter((name) => typeof name === 'string')
      .filter((name) => transportNames.has(name));
  if (!isValueReference(parent, key, inType)) return [];
  if (node.type === 'Identifier' && transportNames.has(String(node.name)))
    return [String(node.name)];
  const property = record(node.property);
  // A test replaces a transport with an assignment, which sends nothing.
  const isReplaced = parent?.type === 'AssignmentExpression' && key === 'left';
  return node.type === 'MemberExpression' &&
    node.computed !== true &&
    !isReplaced &&
    ['globalThis', 'window', 'self'].includes(
      String(record(node.object).name),
    ) &&
    transportNames.has(String(property.name))
    ? [String(property.name)]
    : [];
}

/** True for `window['fetch']` and `Reflect.get(window, 'fetch')`. @param {Record<string, unknown>} node */
function computesTransport(node) {
  const property = record(node.property);
  if (node.type === 'MemberExpression')
    return (
      property.type === 'Literal' && transportNames.has(String(property.value))
    );
  if (node.type !== 'CallExpression') return false;
  const target = record(node.callee);
  const [, name] = Array.isArray(node.arguments)
    ? node.arguments.map(record)
    : [];
  return (
    target.type === 'MemberExpression' &&
    target.computed !== true &&
    record(target.object).name === 'Reflect' &&
    record(target.property).name === 'get' &&
    transportNames.has(String(name?.value))
  );
}

/**
 * The module that a node loads: its path, `null` for a computed path, or
 * `undefined` when the node loads none.
 *
 * @param {Record<string, unknown>} node
 * @returns {{ specifier: string | null; isTypeOnly: boolean; refusal: string } | undefined}
 */
function loadedModule(node) {
  const type = String(node.type);
  /** @param {unknown} source */
  const pathOf = (source) => {
    const { value } = record(source);
    return typeof value === 'string' ? value : null;
  };
  if (
    [
      'ImportDeclaration',
      'ExportNamedDeclaration',
      'ExportAllDeclaration',
      'ImportExpression',
      'TSImportType',
    ].includes(type)
  ) {
    const specifier = pathOf(node.source ?? node.argument);
    if (specifier === null && type !== 'ImportExpression') return undefined;
    return {
      specifier,
      // `import type`, `export type`, and a type-position `import(...)` load
      // nothing at run time. Every other form does.
      isTypeOnly:
        type === 'TSImportType' ||
        node.importKind === 'type' ||
        node.exportKind === 'type',
      refusal: 'Dynamic imports must use a literal path.',
    };
  }
  // TypeScript `import name = require('module')` is an import too.
  if (type === 'TSImportEqualsDeclaration') {
    const reference = record(node.moduleReference);
    return reference.type === 'TSExternalModuleReference'
      ? {
          specifier: pathOf(reference.expression),
          isTypeOnly: node.importKind === 'type',
          refusal: 'import = require(...) must use a literal module path.',
        }
      : undefined;
  }
  if (type === 'CallExpression' && record(node.callee).name === 'require')
    return {
      specifier: pathOf(
        Array.isArray(node.arguments) ? node.arguments[0] : undefined,
      ),
      isTypeOnly: false,
      refusal: 'require must use a literal module path.',
    };
  return undefined;
}

/**
 * True when a manifest declares the package of an import.
 *
 * A declaration package declares the module it describes, but only for a
 * type-only import. TypeScript resolves `import type ... from 'mdast'`
 * through `@types/mdast`, and nothing is loaded at run time. A value import
 * of the same name needs the runtime package, so `import x from 'lodash'`
 * still fails when only `@types/lodash` is declared. A mixed import such as
 * `import { type A, B }` is a value import and is treated as one.
 *
 * @param {Record<string, unknown>} manifest
 * @param {ImportSite} site
 */
function isDeclared(manifest, { specifier, dependency, isTypeOnly }) {
  /** @param {string} name @returns {boolean} */
  const declared = (name) =>
    dependencyGroups.some((group) => name in record(manifest[group]));
  return (
    specifier.startsWith('node:') ||
    builtinModules.includes(specifier) ||
    declared(dependency) ||
    (isTypeOnly && declared(`@types/${dependency}`))
  );
}

/**
 * The chains from one package to each package that it reaches.
 *
 * @param {ReadonlyMap<string, ReadonlySet<string>>} graph
 * @param {string} name
 */
function reached(graph, name) {
  const seen = new Set([name]);
  const chains = [[name]];
  for (const chain of chains)
    for (const next of graph.get(chain.at(-1) ?? name) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      chains.push([...chain, next]);
    }
  return chains;
}

/** @param {ReadonlyMap<string, ReadonlySet<string>>} graph @returns {string[]} */
function graphFailures(graph) {
  /** @type {string[]} */
  const failures = [];
  /** @type {Set<string>} */
  const done = new Set();
  /** @param {string} name @param {string[]} chain */
  function visit(name, chain) {
    if (chain.includes(name)) {
      failures.push(`Package cycle: ${[...chain, name].join(' -> ')}`);
      return;
    }
    if (done.has(name)) return;
    for (const dependency of graph.get(name) ?? []) {
      if (!graph.has(dependency))
        failures.push(`${name}: Missing workspace ${dependency}.`);
      else visit(dependency, [...chain, name]);
    }
    done.add(name);
  }
  for (const name of graph.keys()) visit(name, []);
  return failures;
}

/** @typedef {Awaited<ReturnType<typeof workspaces>>[number]} Package */

/** One run of the check over one tree. */
class BoundaryRun {
  /** @type {string[]} */
  failures = [];
  /** @type {Map<string, Set<string>>} */
  #graph = new Map();
  // The first use of Node of each package, for reach reports.
  /** @type {Map<string, string>} */
  #nodeUse = new Map();
  #directory;
  #rules;
  #packages;
  #publicEntries;

  /** @param {string} directory @param {BoundaryRules} rules @param {Package[]} packages */
  constructor(directory, rules, packages) {
    this.#directory = directory;
    this.#rules = rules;
    this.#packages = packages;
    this.#publicEntries = new Set(
      Object.entries(rules.entries ?? {}).flatMap(([key, entries]) =>
        entries.map((entry) => rules.scope + key + entry.slice(1)),
      ),
    );
  }

  /** @param {string} file */
  #path(file) {
    return relative(this.#directory, file).split(sep).join('/');
  }

  /** @param {string} file @param {string} reason */
  #fail(file, reason) {
    this.failures.push(`${this.#path(file)}: ${reason}`);
  }

  /** The name of a package without the scope. @param {string} name */
  #short(name) {
    const { scope } = this.#rules;
    return name.startsWith(scope) ? name.slice(scope.length) : name;
  }

  /** @param {string} file */
  #owner(file) {
    const item = this.#packages.find(
      ({ path }) => file === path || file.startsWith(path + sep),
    );
    const name = item === undefined ? '' : String(item.manifest.name);
    return { item, key: this.#short(name) };
  }

  /** Why a module or a library needs Node, or `null`. @param {string} specifier */
  #needsNode(specifier) {
    const { nodeOnly, serverOnly, scope } = this.#rules;
    const dependency = packageName(specifier);
    if (isNodeModule(specifier)) return `Node module ${specifier}`;
    if (nodeOnly?.some((library) => names(library, dependency)))
      return `Node-only package ${dependency}`;
    if (
      dependency.startsWith(scope) &&
      serverOnly?.has(this.#short(dependency))
    )
      return `server-only package ${dependency}`;
    return null;
  }

  /** @param {string} name @param {string} use */
  #noteNodeUse(name, use) {
    if (!this.#nodeUse.has(name)) this.#nodeUse.set(name, use);
  }

  /** @param {string} file @param {string} key @param {string} dependency */
  #checkOwner(file, key, dependency) {
    const { libraryOwners = [], scope } = this.#rules;
    const [, holder] =
      libraryOwners.find(([library]) => names(library, dependency)) ?? [];
    if (holder !== undefined && holder !== key)
      this.#fail(file, `Only ${scope}${holder} uses ${dependency}.`);
  }

  /** @param {Package} item */
  checkManifest({ path, manifest }) {
    const { scope, allowed, entries } = this.#rules;
    const name = String(manifest.name);
    const key = this.#short(name);
    if (!name.startsWith(scope) || !(key in allowed))
      this.#fail(path, 'Unknown workspace package.');
    if (this.#graph.has(name))
      this.#fail(path, `Duplicate package name ${name}.`);
    this.#graph.set(name, new Set());
    const exports = record(manifest.exports);
    if (
      !('.' in exports) ||
      Object.keys(exports).some(
        (entry) => entry !== '.' && !entries?.[key]?.includes(entry),
      )
    )
      this.#fail(
        path,
        'Expose only the public package entry point through exports["."].',
      );
    for (const required of ['typecheck', 'build', 'test:unit'])
      if (typeof record(manifest.scripts)[required] !== 'string')
        this.#fail(path, `Missing ${required} script.`);
    for (const group of dependencyGroups)
      for (const dependency of Object.keys(record(manifest[group])))
        this.#checkDeclared(path, name, dependency, group);
  }

  /** @param {string} path @param {string} name @param {string} dependency @param {string} group */
  #checkDeclared(path, name, dependency, group) {
    const { scope, allowed, manifestRule, portable } = this.#rules;
    const key = this.#short(name);
    if (dependency.startsWith(scope)) {
      this.#graph.get(name)?.add(dependency);
      if (!allowed[key]?.includes(this.#short(dependency)))
        this.#fail(path, `Forbidden dependency ${dependency}.`);
    }
    this.#checkOwner(path, key, dependency);
    const reason = manifestRule?.({ key, dependency, group });
    if (reason) this.#fail(path, reason);
    // Test helpers stay in devDependencies and never reach a build.
    if (group === 'devDependencies') return;
    const blocker = this.#needsNode(dependency);
    if (blocker === null) return;
    if (portable.has(key))
      this.#fail(
        path,
        `${name} runs without Node and cannot depend on ${dependency}.`,
      );
    this.#noteNodeUse(name, `${blocker} in ${group}`);
  }

  /**
   * @param {string} file
   * @param {string} specifier
   * @param {boolean} isTest
   * @param {boolean} isTypeOnly
   */
  #checkImport(file, specifier, isTest, isTypeOnly) {
    const { item, key } = this.#owner(file);
    const isRelative = specifier.startsWith('.') || isAbsolute(specifier);
    const target = isRelative ? resolve(file, '..', specifier) : null;
    /** @type {ImportSite} */
    const site = {
      path: this.#path(file),
      key,
      specifier,
      dependency: packageName(specifier),
      target: target === null ? null : this.#path(target),
      isTest,
      isTypeOnly,
    };
    for (const reason of this.#rules.importRule?.(site) ?? [])
      if (reason !== null) this.#fail(file, reason);
    if (item === undefined) return;
    // Handwritten relative imports carry an explicit `.ts` extension, so the
    // resolved path decides whether the target is a test file.
    if (
      !isTest &&
      (site.target === null
        ? isTestSpecifier(specifier)
        : isTestPath(site.target))
    )
      this.#fail(
        file,
        `Production source cannot import test file ${specifier}.`,
      );
    if (target !== null) {
      const { testData } = this.#rules;
      const isSharedData =
        isTest &&
        testData !== undefined &&
        site.target?.startsWith(testData) === true;
      if (this.#owner(target).item !== item && !isSharedData)
        this.#fail(
          file,
          'Relative or absolute imports cannot leave a package.',
        );
    } else if (specifier.startsWith('#'))
      this.#fail(
        file,
        'Package import aliases are not part of the public boundary.',
      );
    else this.#checkPackageImport(file, site, item);
  }

  /** @param {string} file @param {ImportSite} site @param {Package} item */
  #checkPackageImport(file, site, { manifest }) {
    const { scope, allowed, generated, testTransport } = this.#rules;
    const { path, key, specifier, dependency, isTest } = site;
    const name = String(manifest.name);
    if (dependency.startsWith(scope)) {
      this.#graph.get(name)?.add(dependency);
      if (specifier !== dependency && !this.#publicEntries.has(specifier))
        this.#fail(file, `Deep import ${specifier} is forbidden.`);
      if (!allowed[key]?.includes(this.#short(dependency)))
        this.#fail(file, `Forbidden import ${dependency}.`);
    }
    this.#checkOwner(file, key, dependency);
    this.#checkNodeImport(file, name, site);
    // Generated output owns the fetch transport and its client package.
    if (
      httpLibraries.has(dependency) &&
      !generated.some((prefix) => path.startsWith(prefix)) &&
      !(isTest && testTransport?.(path, key, dependency))
    )
      this.#fail(file, `Use generated operations instead of ${dependency}.`);
    if (dependency !== name && !isDeclared(manifest, site))
      this.#fail(file, `Undeclared dependency ${dependency}.`);
  }

  /** @param {string} file @param {string} name @param {ImportSite} site */
  #checkNodeImport(file, name, { path, key, specifier, isTest }) {
    const blocker = this.#needsNode(specifier);
    if (
      blocker === null ||
      this.#rules.buildFiles?.has(path) ||
      (isTest && testModules.has(specifier))
    )
      return;
    if (this.#rules.portable.has(key))
      this.#fail(
        file,
        `${name} runs without Node and cannot import ${specifier}.`,
      );
    if (!isTest) this.#noteNodeUse(name, blocker);
  }

  /** @param {string} file */
  async checkSource(file) {
    const { generated, transport, testLocation } = this.#rules;
    const path = this.#path(file);
    const isTest = isTestPath(path);
    const { item, key } = this.#owner(file);
    const inSource =
      item !== undefined && file.startsWith(resolve(item.path, 'src') + sep);
    if (isTest && !testLocation(path, inSource))
      this.#fail(file, 'No command runs a test file at this path.');
    const contents = await readFile(file, 'utf8');
    const parsed = parseSync(file, contents);
    if (parsed.errors.length) {
      this.#fail(file, 'Source must parse before boundary validation.');
      return;
    }
    const use = generated.some((prefix) => path.startsWith(prefix))
      ? 'free'
      : transport(path, key);
    walk(parsed.program, (node, parent, nodeKey, inType) => {
      this.#checkLoad(file, node, isTest);
      const type = String(node.type);
      const reason = this.#rules.nodeRule?.({ path, key, type, node, isTest });
      if (reason) this.#fail(file, reason);
      if (use !== 'free') this.#checkCall(file, node);
      if (use === 'none')
        this.#checkReference(file, node, parent, nodeKey, inType);
    });
  }

  /** @param {string} file @param {Record<string, unknown>} node @param {boolean} isTest */
  #checkLoad(file, node, isTest) {
    const loaded = loadedModule(node);
    if (loaded === undefined) return;
    if (loaded.specifier !== null)
      this.#checkImport(file, loaded.specifier, isTest, loaded.isTypeOnly);
    else if (
      node.type !== 'ImportExpression' ||
      !this.#rules.computedImports?.has(this.#path(file))
    )
      this.#fail(file, loaded.refusal);
  }

  /** @param {string} file @param {Record<string, unknown>} node */
  #checkCall(file, node) {
    const name = ['CallExpression', 'NewExpression'].includes(String(node.type))
      ? calledTransport(node)
      : '';
    if (name !== '')
      this.#fail(
        file,
        `Handwritten ${name} is outside ${this.#rules.transportPlace}.`,
      );
  }

  /**
   * @param {string} file
   * @param {Record<string, unknown>} node
   * @param {Record<string, unknown> | null} parent
   * @param {string} key
   * @param {boolean} inType
   */
  #checkReference(file, node, parent, key, inType) {
    for (const name of readTransports(node, parent, key, inType))
      this.#fail(
        file,
        `Transport reference ${name} is outside ${this.#rules.transportPlace}.`,
      );
    if (computesTransport(node))
      this.#fail(file, 'Computed HTTP transport access is forbidden.');
  }

  /** The checks that need every file. */
  finish() {
    for (const { manifest } of this.#packages) {
      const name = String(manifest.name);
      if (!this.#rules.portable.has(this.#short(name))) continue;
      for (const chain of reached(this.#graph, name).slice(1)) {
        const use = this.#nodeUse.get(chain.at(-1) ?? '');
        if (use !== undefined)
          this.failures.push(
            `${name}: A package that runs without Node reaches ${use} through ${chain.join(' -> ')}.`,
          );
      }
    }
    this.failures.push(
      ...(this.#rules.finish?.() ?? []),
      ...graphFailures(this.#graph),
    );
  }
}

/**
 * Runs the check over one tree and answers every failure.
 *
 * @param {string} directory
 * @param {BoundaryRules} rules
 * @returns {Promise<{ failures: string[]; packages: number; sources: number }>}
 */
export async function boundaryFailures(directory, rules) {
  const packages = await workspaces(directory);
  const run = new BoundaryRun(directory, rules, packages);
  for (const item of packages) run.checkManifest(item);
  const files = await Promise.all(
    rules.folders.map((folder) => filesIn(resolve(directory, folder))),
  );
  const sources = files
    .flat()
    .filter((file) => /\.(?:[cm]?[jt]s|tsx|jsx)$/.test(file));
  for (const file of sources) await run.checkSource(file);
  run.finish();
  return {
    failures: [...new Set(run.failures)],
    packages: packages.length,
    sources: sources.length,
  };
}

/** @param {string} directory @param {BoundaryRules} rules @returns {Promise<number>} */
export async function checkBoundaries(directory, rules) {
  const result = await boundaryFailures(directory, rules);
  if (result.failures.length > 0) {
    process.stderr.write(`${result.failures.join('\n')}\n`);
    return 1;
  }
  process.stdout.write(
    `Boundary checks passed for ${String(result.packages)} packages and ${String(result.sources)} source files.\n`,
  );
  return 0;
}
