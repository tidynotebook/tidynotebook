/** The messages about images that are not in their notes yet. */
import type { ReactNode } from 'react';
import {
  Button,
  CloseIcon,
  IconButton,
  Inline,
  Notice,
} from '@tidynotebook/ui';
import { keepFocusInPage } from '../../lib/keep-focus.ts';
import { missingImages } from './image-messages.ts';
import { imageQueue } from './image-queue.ts';
import type { WaitingImage } from './image-jobs.ts';

export function ImageNotices({
  images,
  inNote,
}: {
  readonly images: readonly WaitingImage[];
  /** The images belong to the note on the screen, so no message names it. */
  readonly inNote: boolean;
}): ReactNode {
  return missingImages(images, inNote).map(({ ids, message, canRetry }) => (
    <Notice
      key={ids.join()}
      tone="problem"
      message={<span className="wrap-anywhere">{message}</span>}
    >
      <Inline gap={2} justify="end" className="max-md:w-full">
        {canRetry ? (
          <Button
            variant="secondary"
            size="compact"
            onClick={() => {
              imageQueue.retry(ids);
              keepFocusInPage();
            }}
          >
            Try again
          </Button>
        ) : null}
        <IconButton
          glyph={<CloseIcon />}
          label="Dismiss"
          onClick={() => {
            void imageQueue.remove(ids);
            keepFocusInPage();
          }}
        />
      </Inline>
    </Notice>
  ));
}
