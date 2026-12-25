/** The pictures of a note as data, up to a size that a message can carry. */
const megabyte = 1024 * 1024;
export const maxPictureBytes = 15 * megabyte;

export type PictureData = {
  /** The data address of one picture. It rejects when the picture stays out. */
  readonly read: (load: () => Promise<Blob>) => Promise<string>;
  /** Why pictures are not in the file, or an empty text. */
  readonly left: (shown: number, inside: number) => string;
};

async function dataAddress(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts: string[] = [];
  for (let at = 0; at < bytes.length; at += 0x8000)
    parts.push(String.fromCharCode(...bytes.subarray(at, at + 0x8000)));
  return `data:${blob.type};base64,${btoa(parts.join(''))}`;
}

const pictures = (count: number): string =>
  count === 1 ? '1 picture is' : `${String(count)} pictures are`;

export function pictureData(limit = maxPictureBytes): PictureData {
  let used = 0;
  let large = 0;
  return {
    read: async (load) => {
      const blob = await load();
      if (used + blob.size > limit) {
        large += 1;
        throw new Error('The pictures are too large.');
      }
      used += blob.size;
      return dataAddress(blob);
    },
    left: (shown, inside) => {
      const absent = Math.max(0, shown - inside - large);
      return [
        large === 0
          ? ''
          : `${pictures(large)} not in the file, because the file takes ${String(limit / megabyte)} MB of pictures.`,
        absent === 0
          ? ''
          : `${pictures(absent)} not in the file, because ${absent === 1 ? 'it' : 'they'} did not load.`,
      ]
        .filter((text) => text !== '')
        .join(' ');
    },
  };
}
