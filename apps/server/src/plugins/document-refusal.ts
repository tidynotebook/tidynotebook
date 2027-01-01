/**
 * The refusals of a save that a device answers by itself. Each of them leaves
 * the accepted state as it was, so the device keeps its work.
 */
export const documentTitles = {
  epoch_mismatch:
    'The note holds another generation of its document. Read the current document, then save again.',
  unseen_work:
    'The deletion would hide text that this device has not seen. Read the text first.',
  in_trash: 'The note is in Trash. Restore the note, then save again.',
} as const;

export const documentStatus = {
  epoch_mismatch: { status: 409, code: 'epoch_mismatch' },
  unseen_work: { status: 409, code: 'unseen_work' },
  in_trash: { status: 409, code: 'in_trash' },
} as const;
