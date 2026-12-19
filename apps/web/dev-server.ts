/** The Vite server of `pnpm dev`, in front of the server of the application. */
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { serverBoundaries } from '@tidynotebook/core';
import { createServer, type ViteDevServer } from 'vite';

export type WebServerOptions = {
  readonly host: string;
  readonly port: number;
  /** The address of the server of the application. */
  readonly server: string;
  /** Resolves when that server answers, so a restart delays a request and
   * does not fail it. */
  readonly serverReady: () => Promise<void>;
};

export type WebServer = {
  readonly watcher: ViteDevServer['watcher'];
  close(): Promise<void>;
};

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
  const vite = await createServer({
    root: import.meta.dirname,
    configLoader: 'native',
    clearScreen: false,
    logLevel: 'warn',
    server: {
      middlewareMode: { server: listener },
      hmr: { server: listener },
      // The server of the application decides about other origins.
      cors: false,
      proxy: { [pattern]: { target: options.server, ws: true } },
    },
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
    watcher: vite.watcher,
    async close() {
      listener.close();
      listener.closeAllConnections();
      await vite.close();
    },
  };
}
