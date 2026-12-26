import { useRef, useState } from 'react';
import type { ImageProblem, UploadedImage } from '../editor/upload-image.ts';
import { sendImages } from './send-images.ts';

/** The images of a shared item, and what came of each one. */
export function useSharedImages(all: readonly File[]) {
  const sent = useRef(new Map<File, UploadedImage>());
  const [refused, setRefused] = useState<ReadonlyMap<File, string>>(new Map());
  const [sending, setSending] = useState('');
  const images = all.filter((file) => !refused.has(file));

  async function send(
    upload: (file: File) => Promise<UploadedImage | ImageProblem>,
  ): Promise<{
    /** Why the sending stopped, or `null`. */
    readonly lost: string | null;
    /**
     * The images for the note. It is `null` when one was refused now, because
     * the person must know that before the item goes away.
     */
    readonly ready: readonly UploadedImage[] | null;
  }> {
    const { lost, refusedNow } = await sendImages(
      images,
      sent.current,
      upload,
      setSending,
    );
    setSending('');
    if (refusedNow.size > 0)
      setRefused((before) => new Map([...before, ...refusedNow]));
    return {
      lost,
      ready:
        lost === null && refusedNow.size === 0
          ? images.flatMap((file) => sent.current.get(file) ?? [])
          : null,
    };
  }

  return {
    /** The images that can still go into the note. */
    images,
    /** The images that can never go up, with the reason. */
    refused,
    /** The line about the images on their way, or an empty one. */
    sending,
    send,
  };
}
