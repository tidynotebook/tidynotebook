/** The Vite server of `pnpm dev`, in front of the server of the application. */
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { resolve } from 'node:path';
import { serverBoundaries } from '@tidynotebook/core';
import { createServer } from 'vite';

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

const galleryEntry = resolve(
  import.meta.dirname,
  '../../packages/ui/gallery/main.tsx',
);

/** The document of `/gallery`. The build has one document, `index.html`. */
const galleryDocument = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Components</title>
  </head>
  <body class="m-0 bg-app font-sans text-body text-strong antialiased">
    <div id="root"></div>
    <link rel="stylesheet" href="/src/tailwind.css" />
    <script type="module" src="/@fs${galleryEntry}"></script>
  </body>
</html>`;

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
          // Vite watches a file outside its root by itself, and such a watch
          // ends when an editor or git replaces the file. The watch of a
          // folder does not.
          server.watcher.add([...options.folders]);
          server.watcher.on('all', (_event, file) => options.onChange(file));
        },
      },
      {
        name: 'tidynotebook-component-gallery',
        configureServer(server) {
          server.middlewares.use('/gallery', (request, response, next) => {
            server
              .transformIndexHtml('/gallery', galleryDocument)
              .then((html) => {
                response.setHeader('content-type', 'text/html');
                response.end(html);
              }, next);
          });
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
