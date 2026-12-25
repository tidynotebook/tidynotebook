/** The messages about images that are not in their notes yet. */
import type { ReactNode } from 'react';
import { Button, CloseIcon, IconButton, Notice } from '@tidynotebook/ui';
import { missingImages } from './image-messages.ts';
import { imageQueue, type WaitingImage } from './image-queue.ts';

export function ImageNotices({
  images,
  inNote,
}: {
  readonly images: readonly WaitingImage[];
  /** The images belong to the note on the screen, so no message names it. */
  readonly inNote: boolean;
}): ReactNode {
  return missingImages(images, inNote).map(({ ids, message, canRetry }) => (
    <Notice key={ids.join()} tone="problem" message={message}>
      {canRetry ? (
        <Button
          variant="secondary"
          size="compact"
          onClick={() => imageQueue.retry(ids)}
        >
          Try again
        </Button>
      ) : null}
      <IconButton
        glyph={<CloseIcon />}
        label="Dismiss"
        onClick={() => void imageQueue.remove(ids)}
      />
    </Notice>
  ));
}
