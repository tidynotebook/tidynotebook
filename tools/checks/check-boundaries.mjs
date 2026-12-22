import { posix } from 'node:path';
import { record, runCheck } from '../workspace.mjs';
import { checkBoundaries, isNodeModule } from './boundaries.mjs';

/** @type {Record<string, string[]>} */
const allowed = {
  web: [
    'api-client',
    'core',
    'storage-browser',
    'sync',
    'markdown',
    'editor',
    'ui',
    'logging',
  ],
  server: [
    'api-contract',
    'core',
    'storage-server',
    'markdown',
    'logging',
    'mail',
    'ui',
  ],
  'api-contract': [],
  'api-client': [],
  core: [],
  // Accepted index updates parse Markdown inside the same database
  // transaction that advances a head. This server-only adapter may therefore
  // use the shared pure parser, and the edge stays acyclic.
  // The deployment builds its document service here, so the server and the
  // migration command share one adapter over the document package (0081).
  'storage-server': ['core', 'markdown', 'note-document'],
  // The device holds the document of each note, so it reads the same byte
  // API that the server uses (records 0081, 0085).
  'storage-browser': ['core', 'sync', 'note-document'],
  // The device derives its own backlinks from the note bodies it holds, so
  // it reads links with the one shared extractor that the server index uses
  // (record 0037). The edge stays acyclic, because markdown reaches core only.
  sync: ['core', 'api-client', 'markdown'],
  markdown: ['core'],
  logging: [],
  mail: ['core'],
  // The editor binds one live note document to its view (record 0082).
  editor: ['core', 'markdown', 'ui', 'note-document'],
  // The document package owns Yjs behind a byte API and imports no workspace
  // package. Core receives it through a port, never through an import.
  'note-document': [],
  ui: [],
  'sdk-codegen': ['api-contract'],
  // The documentation site of record 0152 renders the guide with the one
  // renderer and the recipes of the interface, and it reads the stylesheet
  // that the build of the web application writes, so it builds after it.
  docs: ['core', 'markdown', 'ui', 'web'],
};
// Core belongs here. The design requires core to run in the browser, so core
// must stay free of Node built-in modules and server-only packages.
const browser = new Set([
  'web',
  'api-client',
  'core',
  'storage-browser',
  'sync',
  'markdown',
  'editor',
  'ui',
  'logging',
  'mail',
  'note-document',
]);
const nodeOnly = [
  'pg',
  'fastify',
  'fastify-plugin',
  'drizzle-orm',
  'drizzle-kit',
  'better-auth',
  'sharp',
  'dotenv',
  '@fastify/',
  '@better-auth/',
];
const coreForbidden = new Set([
  'react',
  'react-dom',
  'fastify',
  'drizzle-orm',
  'dexie',
]);
const syncForbidden = new Set(['dexie', 'react', 'react-dom']);
const dependencyFree = new Set(['core', 'logging']);
// A WebSocket library opens a socket or serves one. The generated socket
// entry states every address and message (record 0126), so a library enters
// only through a file that this list names: the one mount of the server
// (record 0129) and the one browser transport (record 0130).
const socketLibraries = new Set([
  'ws',
  'isomorphic-ws',
  '@fastify/websocket',
  'partysocket',
  'reconnecting-websocket',
  'socket.io',
  'socket.io-client',
]);
const socketFiles = new Set([
  'apps/server/src/plugins/websocket.ts',
  'packages/api-client/src/socket.ts',
]);
// These files connect maintained protocols or cache static application assets.
// They remain subject to imports, dependency direction, and package cycle checks.
// The Sentry adapter posts envelopes with its own deadline (record 0260), and
// so does the sink of the browser error reports (record 0264).
const protocolFiles = new Set([
  'apps/server/src/auth/better-auth.ts',
  'apps/server/src/mcp/protocol.ts',
  'apps/server/src/telemetry/sentry.ts',
  'apps/server/src/telemetry/browser-errors.ts',
]);
// The installed worker routes by address, so it reads a URL that no generated
// operation produced. `routing.ts` holds those decisions and the worker holds
// their effects.
const assetFiles = new Set([
  'apps/web/src/pwa/service-worker.ts',
  'apps/web/src/pwa/routing.ts',
]);
// Build configuration runs in Node during the build and is never shipped to
// a browser, so it may read the file system and compose paths. Every other
// rule, including the dependency direction, still applies to it.
// `precache.ts` is the build step that compiles the installed worker and
// names its precache. It sits with the worker it builds, and the declaration
// build of apps/web excludes it, so no browser bundle can reach it.
// `debug-ids.ts` writes the debug IDs into the source maps after the build,
// and the declaration build excludes it for the same reason.
const buildFiles = new Set([
  'apps/web/vite.config.ts',
  'apps/web/dev-server.ts',
  'apps/web/src/pwa/precache.ts',
  'apps/web/src/debug-ids.ts',
]);
// The handwritten client configuration named in the plan. It may pass a fetch
// implementation and a base URL to the generated client. It must not call fetch
// itself, so the call rule below stays active for it.
const clientConfigFiles = new Set(['packages/api-client/src/configure.ts']);
// Decision 0018 keeps apps/web/src/lib/ pure: a helper there holds no React and
// reaches no screen. A lib file that imports react, react-dom, or a relative
// path into shell/ or features/ would turn the frame edge around, so the check
// forbids it. The rule stays inside lib/, because shell/ and features/ may
// import lib/ freely. A stricter cross-feature ban (one feature may reach
// another only through app/ or lib/) is not added here: shell/ composes every
// feature and several features still share helpers by direct import, so that
// ban would flag true edges today. It waits until those edges move behind lib/.
const webLibPrefix = 'apps/web/src/lib/';
// Record 0153. The client script of the documentation site runs in the
// browser with no bundler, so it imports the modules of its own folder and
// nothing else: no package, and no Node module.
const docsClientPrefix = 'apps/docs/src/client/';
// The search index of that site is a file that the build writes beside the
// pages, not a module of the source, so the one module that loads it computes
// its address from the base path of the site.
const indexLoaderFiles = new Set(['apps/docs/src/client/search-index.ts']);
const webReactPackages = new Set(['react', 'react-dom']);
const webScreenPrefixes = ['apps/web/src/shell/', 'apps/web/src/features/'];
// Record 0082. Yjs stays behind the note document package: only that package
// imports it at run time, and a type-only import is the one other use. The
// editor alone reads the live document through the private bridge entry and
// alone imports the CodeMirror binding, so no Yjs value reaches core, sync,
// storage, or a web feature.
const yjsOwner = 'note-document';
const yjsPackages = new Set(['yjs', 'lib0']);
const editorBinding = 'y-codemirror.next';
const editorBridgeEntry = '@tidynotebook/note-document/editor-bridge';
const bridgeReaders = new Set(['editor']);
const operatorEntry = '@tidynotebook/api-client/operator';
// Explicit entry points isolate the editor bridge, React-free UI recipes, the
// theme and the response schemas of the operator client.
const entries = {
  'api-client': ['./operator'],
  [yjsOwner]: ['./editor-bridge'],
  logging: ['./sentry'],
  ui: ['./public-footer', './static', './theme.css'],
};
/** The test data that a test file of any package may import (record 0155). */
const sharedTestDataPrefix = 'packages/markdown/test-data/';
const generated = [
  'packages/api-client/src/generated/',
  'packages/api-contract/src/generated/',
];
const uiStaticEntries = [
  '@tidynotebook/logging/sentry',
  '@tidynotebook/ui/public-footer',
  '@tidynotebook/ui/static',
];

/** @param {string} path @param {string} key */
function transport(path, key) {
  // Application code owns the generated HTTP boundary. Only the generator
  // workspace is outside this rule, because it produces the boundary rather
  // than using it.
  if (key === '' || key === 'sdk-codegen') return 'free';
  if (protocolFiles.has(path) || assetFiles.has(path)) return 'free';
  return clientConfigFiles.has(path) ? 'reference' : 'none';
}

/** @type {NonNullable<import('./boundaries.mjs').BoundaryRules['manifestRule']>} */
function manifestRule({ key, dependency, group }) {
  if (key === 'core' && coreForbidden.has(dependency))
    return `Core cannot depend on ${dependency}.`;
  if (key === 'sync' && syncForbidden.has(dependency))
    return `Sync cannot depend on ${dependency}.`;
  if (group !== 'devDependencies' && dependencyFree.has(key))
    return `@tidynotebook/${key} cannot declare a runtime dependency.`;
  return null;
}

/** @typedef {import('./boundaries.mjs').ImportSite} ImportSite */

/** The rules of a file by its place. @param {ImportSite} site */
function placeRules({ path, key, specifier, dependency, target, isTest }) {
  const inLib = path.startsWith(webLibPrefix);
  return [
    specifier.startsWith('@modelcontextprotocol/') &&
    !path.startsWith('apps/server/src/mcp/')
      ? 'The MCP SDK belongs only in apps/server/src/mcp/ (record 0225).'
      : null,
    key === 'server' &&
    dependency === '@tidynotebook/ui' &&
    !uiStaticEntries.includes(specifier)
      ? 'The server imports only the React-free public footer and static entries of ui.'
      : null,
    // Decision 0018 keeps apps/web/src/lib/ pure. React never enters it.
    inLib && webReactPackages.has(dependency)
      ? 'A file in apps/web/src/lib/ is pure. It cannot import React (decision 0018).'
      : null,
    // A lib helper is pure, so it never reaches back into a screen.
    inLib && webScreenPrefixes.some((prefix) => target?.startsWith(prefix))
      ? 'A file in apps/web/src/lib/ is pure. It cannot import a shell/ or features/ module (decision 0018).'
      : null,
    path.startsWith(docsClientPrefix) &&
    !isTest &&
    !target?.startsWith(docsClientPrefix)
      ? `The client script of the docs site imports only modules of ${docsClientPrefix} (record 0153), not ${specifier}.`
      : null,
    // Decision 0018 removed apps/server/src/http/. A cross-cutting Fastify
    // concern lives in apps/server/src/plugins/ and a resource controller lives
    // in apps/server/src/routes/. An import that still points at the old
    // directory must fail here rather than surface later as a type error.
    // NOTE: a routes/ file may not import a store, but the checker does not
    // forbid one routes/ file from importing another. handlers.ts is the
    // aggregator that composes every resource controller, and export, history,
    // search, sync, attachments, and workspaces reuse helpers from files.ts and
    // accounts.ts. A blanket routes-to-routes ban would flag all of these true
    // edges, so this rule stays scoped to the removed http/ path.
    /^apps\/server\/src\/http(?:\/|$)/.test(target ?? '')
      ? 'apps/server/src/http is removed. Import from plugins/ or routes/ (decision 0018).'
      : null,
  ];
}

/** The rules of a library that one place holds. @param {ImportSite} site */
function libraryRules({ path, key, specifier, dependency, isTypeOnly }) {
  return [
    specifier === editorBridgeEntry && !bridgeReaders.has(key)
      ? 'Only packages/editor reads the private editor bridge (record 0082).'
      : null,
    specifier === operatorEntry
      ? 'Only a service outside this repository uses the operator client. Its schemas must not reach the web application.'
      : null,
    yjsPackages.has(dependency) && key !== yjsOwner && !isTypeOnly
      ? `Only packages/note-document imports ${dependency} at run time (record 0082).`
      : null,
    dependency === editorBinding && !bridgeReaders.has(key)
      ? `Only packages/editor imports ${editorBinding} (record 0082).`
      : null,
    dependency === 'pino' &&
    path !== 'apps/server/src/logging.ts' &&
    key !== 'logging'
      ? 'Pino belongs in the shared logging package or the server sink adapter.'
      : null,
    socketLibraries.has(dependency) && !socketFiles.has(path)
      ? `Use the generated socket entry instead of ${dependency}, or name this adapter file in the socket list.`
      : null,
  ];
}

/** The rules of a package about its own imports. @param {ImportSite} site */
function packageRules({
  path,
  key,
  specifier,
  dependency,
  isTest,
  isTypeOnly,
}) {
  return [
    key === 'core' &&
    (coreForbidden.has(dependency) || dependency === '@tidynotebook/api-client')
      ? `Core cannot import ${dependency}.`
      : null,
    key === 'sync' && syncForbidden.has(dependency)
      ? `Sync cannot import ${dependency}.`
      : null,
    key === 'server' &&
    !isTest &&
    !isTypeOnly &&
    (dependency === 'pg' || dependency === 'drizzle-orm') &&
    path !== 'apps/server/src/auth/better-auth.ts'
      ? 'Use the storage-server port for database access.'
      : null,
    key === 'storage-server' &&
    dependency === '@aws-sdk/client-s3' &&
    !path.startsWith('packages/storage-server/src/object-store/s3-store/')
      ? 'Use the object store port for S3 access.'
      : null,
    key === 'docs' &&
    !isTest &&
    ['fs', 'node:fs'].includes(dependency) &&
    !['apps/docs/src/build.ts', 'apps/docs/src/serve.ts'].includes(path)
      ? 'Only the docs build and server read or write files.'
      : null,
    dependencyFree.has(key) && !isTest && !isNodeModule(specifier)
      ? `@tidynotebook/${key} cannot import an external module.`
      : null,
  ];
}

// The modules that each module loads, for the check of React contexts.
/** @type {Map<string, Set<string>>} */
const loads = new Map();
/** @type {Set<string>} */
const contextModules = new Set();

/** @param {ImportSite} site */
function noteLoad({ path, specifier, isTypeOnly }) {
  if (isTypeOnly) return;
  const [scope, name, entry = 'index'] = specifier.split('/');
  const loaded = specifier.startsWith('.')
    ? posix.join(posix.dirname(path), specifier)
    : scope === '@tidynotebook'
      ? `packages/${name}/src/${entry}.ts`
      : null;
  if (loaded !== null)
    loads.set(path, (loads.get(path) ?? new Set()).add(loaded));
}

/** The plain name that a call or a construction uses. @param {Record<string, unknown>} node */
function calleeName(node) {
  const target = record(node.callee);
  return String(target.name ?? record(target.property).name);
}

/** @type {NonNullable<import('./boundaries.mjs').BoundaryRules['nodeRule']>} */
function nodeRule({ path, key, type, node, isTest }) {
  if (
    type === 'CallExpression' &&
    !isTest &&
    calleeName(node) === 'createContext'
  )
    contextModules.add(path);
  // A bare pool has no listener for the error of an idle client, which
  // stops the process, and its end resolves before its sockets close.
  // `openPool` of `packages/storage-server/src/pool.ts` answers both, so it
  // is the one place that constructs a pool.
  if (
    type === 'NewExpression' &&
    !isTest &&
    path !== 'packages/storage-server/src/pool.ts' &&
    calleeName(node) === 'Pool'
  )
    return 'Open a connection pool with openPool of storage-server.';
  if (generated.some((prefix) => path.startsWith(prefix))) return null;
  if (
    type === 'NewExpression' &&
    ['URL', 'URLSearchParams'].includes(String(record(node.callee).name)) &&
    ['web', 'sync', 'api-client'].includes(key) &&
    transport(path, key) === 'none'
  )
    return 'Application URL construction belongs in generated output.';
  if (
    assetFiles.has(path) &&
    type === 'Literal' &&
    typeof node.value === 'string' &&
    /(?:^|\/)api(?:\/|$)/.test(node.value)
  )
    return 'The asset worker cannot cache application API paths.';
  return null;
}

// Vite gives a new address to each module above an edited file, also above the
// component that accepts the edit. The next edit then loads a second copy of
// that module. A copy of a component is harmless, but a copy of a context has
// no provider, and the page loses its state.
function contextFailures() {
  /** @type {string[]} */
  const failures = [];
  for (const start of contextModules) {
    const seen = new Set([start]);
    const queue = [[start]];
    for (const chain of queue) {
      const current = chain.at(-1) ?? start;
      if (current.endsWith('.tsx')) {
        failures.push(
          `${start}: A module that creates a React context must not load a component file: ${chain.join(' -> ')}. An edit of that file gives the development server a second copy of the context with no provider. Use \`import type\`, or move the value to the hook that reads the context.`,
        );
        break;
      }
      for (const next of loads.get(current) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push([...chain, next]);
      }
    }
  }
  return failures;
}

await runCheck((directory) =>
  checkBoundaries(directory, {
    scope: '@tidynotebook/',
    folders: ['apps', 'packages', 'tools'],
    allowed,
    entries,
    portable: browser,
    nodeOnly,
    serverOnly: new Set(['server', 'storage-server']),
    buildFiles,
    computedImports: indexLoaderFiles,
    testData: sharedTestDataPrefix,
    generated,
    transport,
    transportPlace: 'the generated HTTP boundary',
    testLocation: (path, inSource) =>
      inSource || /^tools\/[^/]+\/[^/]+$/.test(path),
    manifestRule,
    importRule(site) {
      noteLoad(site);
      if (site.key === '' || site.target !== null) return placeRules(site);
      return [
        ...placeRules(site),
        ...libraryRules(site),
        ...packageRules(site),
      ];
    },
    nodeRule,
    finish: contextFailures,
  }),
);
