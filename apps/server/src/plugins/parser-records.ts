/** The log records of the worker that parses the large notes. */
import type { Logger } from '@tidynotebook/logging';
import { setNoteParserObserver } from '@tidynotebook/storage-server';
import type { FastifyInstance } from 'fastify';

export function recordParserFaults(app: FastifyInstance, logger: Logger): void {
  setNoteParserObserver((reason) => {
    logger.emit('note_parser.failed', { reason });
  });
  app.addHook('onClose', async () => {
    setNoteParserObserver(null);
  });
}
