import { fail, ok, type RequestWork } from './model.ts';
import type { DocumentService } from './ports.ts';

/**
 * The work after which a changeset, or the rename of a tag in one note, takes
 * no further text work. A save that comes alone never meets this limit, and a
 * device sends each save of a refused changeset alone.
 */
export const maxRequestWork = 64_000_000;

/** The work after which other requests run. */
const turnWork = 250_000;

/** Starts the count of the text work of one changeset, or of one note. */
export function startWork(
  service: Pick<DocumentService, 'nextTurn'>,
): RequestWork {
  let turned = 0;
  const work: RequestWork = {
    spent: 0,
    fileId: '',
    start: async (fileId) => {
      if (work.spent - turned >= turnWork) {
        turned = work.spent;
        await service.nextTurn?.();
      }
      work.fileId = fileId;
    },
    open: async (fileId) => {
      if (work.spent >= maxRequestWork)
        return fail('document_too_complex', [fileId]);
      await work.start(fileId);
      return ok(undefined);
    },
  };
  return work;
}
