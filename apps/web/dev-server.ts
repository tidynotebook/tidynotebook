/** The Vite server of `pnpm dev`, in front of the server of the application. */
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { serverBoundaries } from '@tidynotebook/core';
import {
  createServer,
  type EnvironmentModuleGraph,
  type EnvironmentModuleNode,
} from 'vite';

export type WebServerOptions = {
  readonly host: string;
  readonly port: number;
  /** The address of the server of the application. */
  readonly server: string;
  /** Resolves when that server answers, so a restart delays a request and
   * does not fail it. */
  readonly serverReady: () => Promise<void>;
  /** The folders to watch outside this package. */
  readonly folders: readonly string[];
  readonly onChange: (file: string) => void;
};

export type WebServer = {
  close(): Promise<void>;
};

/** The modules that the page loads again after a change of `changed`: the
 * module and its importers, up to the first ones that accept the change. */
function reloadedModules(
  changed: EnvironmentModuleNode,
): Set<EnvironmentModuleNode> {
  const reloaded = new Set([changed]);
  for (const module of reloaded) {
    if (module.isSelfAccepting) continue;
    for (const importer of module.importers)
      if (!importer.acceptedHmrDeps.has(module)) reloaded.add(importer);
  }
  return reloaded;
}

/**
 * Vite gives a new address to each importer of a changed module, also to those
 * above the component that accepted the change. The page keeps the old copies
 * of those. The next edit of a component that imports one of them then loads a
 * second copy, with React contexts that have no provider, and the page goes
 * back to its start state. Here they keep their address.
 */
function keepAddressesOfKeptModules(graph: EnvironmentModuleGraph): void {
  const invalidate = graph.invalidateModule.bind(graph);
  let addresses: Map<EnvironmentModuleNode, number> | undefined;
  graph.invalidateModule = (module, seen, timestamp, isHmr, soft) => {
    if (!isHmr || timestamp === undefined) {
      invalidate(module, seen, timestamp, isHmr, soft);
      return;
    }
    // Vite calls this method again for each importer.
    if (addresses) {
      if (!addresses.has(module))
        addresses.set(module, module.lastHMRTimestamp);
      invalidate(module, seen, timestamp, isHmr, soft);
      return;
    }
    const reloaded = reloadedModules(module);
    addresses = new Map();
    try {
      invalidate(module, seen, timestamp, isHmr, soft);
      for (const [importer, address] of addresses)
        importer.lastHMRTimestamp = address;
      for (const each of reloaded) each.lastHMRTimestamp = timestamp;
    } finally {
      addresses = undefined;
    }
  };
}

export async function startWebServer(
  options: WebServerOptions,
): Promise<WebServer> {
  // The readiness probe is an operation of the server outside the boundaries.
  const paths = [...serverBoundaries, '/ready'];
  const pattern = `^(?:${paths.join('|').replaceAll('.', '\\.')})(?:[/?]|$)`;
  const answered = new RegExp(pattern);
  // With a listener of its own, Vite ends the process at SIGTERM before the
  // caller can stop the server of the application.
  const listener = createHttpServer();
  // The proxy keeps its upgrade handler after a restart of Vite, and two
  // handlers break each socket. It gets a server that never listens, so the
  // plugin below can clear the old handler.
  const proxied = createHttpServer();
  listener.on('upgrade', (...upgrade) => proxied.emit('upgrade', ...upgrade));
  const vite = await createServer({
    root: import.meta.dirname,
    configLoader: 'native',
    clearScreen: false,
    logLevel: 'warn',
    server: {
      middlewareMode: { server: proxied },
      ws: { server: listener },
      // The server of the application decides about other origins.
      cors: false,
      proxy: { [pattern]: { target: options.server, ws: true } },
    },
    plugins: [
      {
        name: 'tidynotebook-source-folders',
        // Vite calls this again after a change of its configuration, which
        // makes a new watcher.
        configureServer(server) {
          proxied.removeAllListeners('upgrade');
          keepAddressesOfKeptModules(server.environments.client.moduleGraph);
          // Vite watches a file outside its root by itself, and such a watch
          // ends when an editor or git replaces the file. The watch of a
          // folder does not.
          server.watcher.add([...options.folders]);
          server.watcher.on('all', (_event, file) => options.onChange(file));
        },
      },
    ],
  });
  listener.on('request', (request, response) => {
    const serve = (): void => vite.middlewares(request, response);
    if (answered.test(request.url ?? ''))
      void options.serverReady().then(serve);
    else serve();
  });
  listener.listen(options.port, options.host);
  await once(listener, 'listening');
  return {
    async close() {
      listener.close();
      listener.closeAllConnections();
      await vite.close();
    },
  };
}
