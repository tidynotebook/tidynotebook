/** The Fastify instance, with the bounds of a request and of its log. */
import { randomUUID } from 'node:crypto';
import type { Socket } from 'node:net';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import type { AppOptions } from '../app-options.ts';
import type { ServerConfig } from '../config.ts';
import { requestChildLogger } from '../log-context.ts';
import { readProperty } from '../values.ts';

/**
 * Accepted shape of a caller supplied correlation id. It matches the contract
 * schema of the `x-request-id` header, so an echoed value always passes the
 * response check as well.
 */
const requestIdPattern = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * The longest wait for the request line and the headers of one request.
 *
 * The total receive bound of `config.limits.requestTimeoutMs` covers the whole
 * request, so it has to be long enough for the largest upload body. The
 * headers of every operation fit in one packet, so they keep a short bound of
 * their own and a sender that trickles a header list reaches nothing. Node
 * refuses a header bound that is longer than the request bound, so the smaller
 * of the two wins.
 */
const maxHeadersTimeoutMs = 10000;

/** The caller's correlation id when it is usable, otherwise a new UUID. */
export function requestId(supplied: unknown): string {
  return typeof supplied === 'string' && requestIdPattern.test(supplied)
    ? supplied
    : randomUUID();
}

/** The bounds that every listener of this server puts on the headers. */
export function headerBounds(limits: ServerConfig['limits']) {
  return {
    maxHeaderSize: limits.headerBytes,
    headersTimeout: Math.min(maxHeadersTimeoutMs, limits.requestTimeoutMs),
  };
}

/**
 * Answers a request that Node could not parse, as the framework does, and
 * logs nothing. The default handler of the framework logs the error with its
 * raw packet, which can hold the edge proof and other headers.
 */
function answerClientError(error: Error, socket: Socket): void {
  const code = readProperty(error, 'code');
  if (code === 'ECONNRESET' || socket.destroyed) return;
  const [status, reason] =
    code === 'ERR_HTTP_REQUEST_TIMEOUT'
      ? ['408', 'Request Timeout']
      : code === 'HPE_HEADER_OVERFLOW'
        ? ['431', 'Request Header Fields Too Large']
        : ['400', 'Bad Request'];
  if (socket.writable)
    socket.write(
      `HTTP/1.1 ${status} ${reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
    );
  socket.destroy();
}

export function createInstance(
  config: ServerConfig,
  logStream: AppOptions['logStream'],
): FastifyInstance {
  return Fastify({
    // Request headers are never logged. The serializer records the method,
    // the redacted URL, and the host name, and nothing else, so a credential
    // in a header cannot reach a log record. Redaction by omission is
    // stronger than a redaction list, which only covers the header names that
    // someone remembered to add.
    //
    // It records no client address. It used to read a `remoteAddress` member
    // that a request does not carry, so the field was always empty and the
    // record claimed something it never held. `./request-log.ts` is the one
    // request log of this server (record 0020) and it records no address
    // either, so nothing here decides a privacy question by accident.
    logger:
      config.logLevel === 'silent'
        ? false
        : {
            level: config.logLevel,
            serializers: {
              req: (request: {
                readonly method?: unknown;
                readonly url?: unknown;
                readonly hostname?: unknown;
              }) => ({
                method:
                  typeof request.method === 'string' ? request.method : '',
                hostname:
                  typeof request.hostname === 'string' ? request.hostname : '',
              }),
            },
            ...(logStream === undefined ? {} : { stream: logStream }),
          },
    // The configured proxies are the only senders whose forwarded headers this
    // server believes. An empty list is `false`, which is the Fastify default
    // and the default of every deployment: the client address is then the peer
    // address of the socket and a forwarded header changes nothing. The list
    // makes `request.ip` the one answer to "who is the caller", and the
    // attempt limit keys on it. See decision 0043.
    trustProxy:
      config.trustedProxies.length === 0 ? false : [...config.trustedProxies],
    bodyLimit: config.limits.bodyBytes,
    // The router carries no bound of its own. Node counts the request line in
    // the header budget, so no path parameter can be longer than the header
    // limit, and a shorter bound here would only decide which answer a long
    // address gets. That answer was the framework's own 414 notice: it names
    // an engine code, it repeats the whole address, and it passes neither the
    // problem handler nor the one document of the reader path. A long token of
    // a published link now reads exactly like an unknown one (decision 0047).
    routerOptions: { maxParamLength: config.limits.headerBytes },
    requestTimeout: config.limits.requestTimeoutMs,
    // Fastify's own header limit is a server option, so it is applied here
    // rather than per route.
    http: headerBounds(config.limits),
    genReqId: (request) => requestId(request.headers['x-request-id']),
    childLoggerFactory: requestChildLogger,
    // `./request-log.ts` writes the one request record of this server, so the
    // framework writes none of its own. The top level `disableRequestLogging`
    // option that used to say this is deprecated in Fastify 5 and goes in
    // Fastify 6, and it wrote a deprecation notice to the operator on every
    // start. Fastify takes an instance here and refuses a class.
    logController: new LogController({ disableRequestLogging: true }),
    clientErrorHandler: answerClientError,
  });
}
