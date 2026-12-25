import { fail, ok, type RequestWork } from './model.ts';
import type { DocumentService } from './ports.ts';

/**
 * The work after which one changeset takes no further text work. A save that
 * comes alone never meets this limit, and a device sends each save of a
 * refused changeset alone.
 */
export const maxChangesetWork = 16_000_000;

/** The work after which the rename of a tag leaves one note as it is. */
export const maxNoteWork = 4 * maxChangesetWork;

/** The work after which a changeset lets other requests run. */
const turnWork = 250_000;

/** Starts the count of the text work of one changeset, or of one note. */
export function startWork(
  service: Pick<DocumentService, 'nextTurn'>,
  limit = maxChangesetWork,
): RequestWork {
  let turned = 0;
  const work: RequestWork = {
    spent: 0,
    fileId: '',
    open: async (fileId) => {
      if (work.spent >= limit) return fail('document_too_complex', [fileId]);
      if (work.spent - turned >= turnWork) {
        turned = work.spent;
        await service.nextTurn?.();
      }
      work.fileId = fileId;
      return ok(undefined);
    },
  };
  return work;
}
