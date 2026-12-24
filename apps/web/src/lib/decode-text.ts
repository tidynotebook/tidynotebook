/** The text of a file, which an older editor can keep in another encoding. */
export function decodeText(bytes: Uint8Array): {
  readonly text: string;
  /** Whether the bytes are already what the workspace stores. */
  readonly exact: boolean;
} {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe)
    return { text: new TextDecoder('utf-16le').decode(bytes), exact: false };
  if (first === 0xfe && second === 0xff)
    return { text: new TextDecoder('utf-16be').decode(bytes), exact: false };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, exact: first !== 0xef || second !== 0xbb };
  } catch {
    return {
      text: new TextDecoder('windows-1252').decode(bytes),
      exact: false,
    };
  }
}
