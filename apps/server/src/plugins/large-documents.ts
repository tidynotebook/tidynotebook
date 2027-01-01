/** The log record of a document that needs much work to load. */
import type { Logger } from '@tidynotebook/logging';
import { setLargeDocumentObserver } from '@tidynotebook/storage-server';
import type { FastifyInstance } from 'fastify';

export function recordLargeDocuments(
  app: FastifyInstance,
  logger: Logger,
): void {
  setLargeDocumentObserver(({ fileId, work }) => {
    logger.emit('document.large_load', { fileId, work });
  });
  app.addHook('onClose', async () => {
    setLargeDocumentObserver(null);
  });
}
