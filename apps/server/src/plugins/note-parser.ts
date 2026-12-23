/** The life and the log records of the worker that parses the large notes. */
import type { Logger } from '@tidynotebook/logging';
import {
  setNoteParserObserver,
  startNoteParser,
  stopNoteParser,
} from '@tidynotebook/storage-server';
import type { FastifyInstance } from 'fastify';

export function runNoteParser(app: FastifyInstance, logger: Logger): void {
  setNoteParserObserver((reason) => {
    logger.emit('note_parser.failed', { reason });
  });
  app.addHook('onListen', async () => {
    startNoteParser();
  });
  app.addHook('onClose', async () => {
    stopNoteParser();
    setNoteParserObserver(null);
  });
}
