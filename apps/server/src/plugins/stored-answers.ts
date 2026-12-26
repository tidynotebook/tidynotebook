/** Which answers a browser may keep. */
import type { FastifyInstance } from 'fastify';

/** The protocol answers of Better Auth state their own rule. */
const authPrefix = '/api/auth/';

function isApiAnswer(url: string): boolean {
  return url.startsWith('/api/') && !url.startsWith(authPrefix);
}

/**
 * Tells the browser to keep no answer of the API that states no rule itself.
 *
 * Without a rule, Firefox keeps the answer and gives it again with the status
 * 200 while it has no connection. The application then takes an old answer for
 * a new one. An answer with an entity tag stays as its route made it, because
 * the browser needs the kept copy to ask with that tag.
 */
export function keepNoAnswers(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply) => {
    if (
      isApiAnswer(request.url) &&
      !reply.hasHeader('cache-control') &&
      !reply.hasHeader('etag')
    )
      reply.header('cache-control', 'no-store');
  });
}
