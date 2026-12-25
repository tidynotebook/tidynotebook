/** A picture for other people, without the place and the names in its data. */
import { cleanPicture } from '@tidynotebook/core';

/** Rejects when the bytes are no picture that this app takes. */
export async function cleanPictureBlob(picture: Blob): Promise<Blob> {
  const clean = cleanPicture(new Uint8Array(await picture.arrayBuffer()));
  if (clean === null) throw new Error('The file is not a known picture.');
  return new Blob([clean], { type: picture.type });
}
