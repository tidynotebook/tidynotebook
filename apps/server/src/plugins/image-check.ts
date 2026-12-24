/** The log records of the image checks that gave no answer. */
import type { Logger } from '@tidynotebook/logging';
import type { FastifyInstance } from 'fastify';
import { setImageCheckObserver } from '../jobs/inspect-image.ts';

export function reportImageChecks(app: FastifyInstance, logger: Logger): void {
  setImageCheckObserver((fault) => {
    logger.emit('image_check.failed', fault);
  });
  app.addHook('onClose', async () => {
    setImageCheckObserver(null);
  });
}
