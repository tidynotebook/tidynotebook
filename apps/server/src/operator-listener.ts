/**
 * The second listener of the operator API (see `./edge-gate.ts`).
 *
 * It hands each request to the same Fastify instance, so a request on it runs
 * every hook and limit of the public listener. The gate reads which listener
 * accepted a connection from the set below, never from the request, so no
 * header, host name or forwarded address can move a request to this listener.
 *
 * This listener answers the metrics itself. The instance has no such route, so
 * the public listener cannot serve them.
 */
import { once } from 'node:events';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { metricsMediaType, metricsPath, type Metrics } from './metrics.ts';

const operatorSockets = new WeakSet<Socket>();

/** Whether the operator listener accepted the connection of a request. */
export function onOperatorListener(request: IncomingMessage): boolean {
  return operatorSockets.has(request.socket);
}

/** The socket and the limits of the operator listener. */
export type OperatorListenerOptions = {
  readonly host: string;
  readonly port: number;
  /** The header and time limits of the public listener. */
  readonly maxHeaderSize: number;
  readonly headersTimeout: number;
  readonly requestTimeout: number;
  readonly metrics?: Metrics | undefined;
};

const listeners = new WeakMap<FastifyInstance, () => Promise<number>>();

/**
 * Builds the operator listener of an instance before it starts. Closing the
 * instance closes the listener first. `listenOperator` opens its socket, after
 * `app.ready()` and before the public listener, so the public readiness
 * answer never reports a server whose operator port is not open.
 */
export function attachOperatorListener(
  app: FastifyInstance,
  options: OperatorListenerOptions,
): void {
  const server = createServer(
    {
      maxHeaderSize: options.maxHeaderSize,
      headersTimeout: options.headersTimeout,
      requestTimeout: options.requestTimeout,
    },
    (request, response) => {
      if (
        options.metrics !== undefined &&
        request.method === 'GET' &&
        request.url === metricsPath
      ) {
        response
          .writeHead(200, {
            'content-type': metricsMediaType,
            'cache-control': 'no-store',
          })
          .end(options.metrics.render());
        return;
      }
      app.routing(request, response);
    },
  );
  server.on('connection', (socket: Socket) => {
    operatorSockets.add(socket);
  });
  // The operator listener closes and drains before the public listener and
  // before any close hook ends a datastore, so an open operator request keeps
  // every dependency until it completes.
  app.addHook('preClose', async () => {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeIdleConnections();
    await closed;
  });
  listeners.set(app, async () => {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port, options.host, () => {
        server.off('error', reject);
        resolve();
      });
    });
    const address: AddressInfo | string | null = server.address();
    return typeof address === 'object' && address !== null
      ? address.port
      : options.port;
  });
}

/**
 * Opens the socket of the operator listener of an instance, and returns its
 * port. An instance with no operator listener returns `null`.
 */
export async function listenOperator(
  app: FastifyInstance,
): Promise<number | null> {
  const listen = listeners.get(app);
  return listen === undefined ? null : listen();
}
