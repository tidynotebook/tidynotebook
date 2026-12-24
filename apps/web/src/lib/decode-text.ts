/** Enough bytes to know the encoding of a text. */
const sampleBytes = 4096;

/**
 * The byte order of a text in UTF-16 with no mark, or `null`. A letter of a
 * Western language has a zero in the same one of its two bytes.
 */
function utf16Order(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const pairs = Math.floor(Math.min(bytes.length, sampleBytes) / 2);
  if (pairs === 0 || bytes.length % 2 !== 0) return null;
  let first = 0;
  let second = 0;
  for (let at = 0; at < pairs * 2; at += 2) {
    if (bytes[at] === 0) first += 1;
    if (bytes[at + 1] === 0) second += 1;
  }
  if (first === 0 && second * 2 > pairs) return 'utf-16le';
  if (second === 0 && first * 2 > pairs) return 'utf-16be';
  return null;
}

/**
 * The text of a file, which an older editor can keep in another encoding. A
 * file that is no text can give NUL characters, which no note can hold.
 */
export function decodeText(bytes: Uint8Array): {
  readonly text: string;
  /** Whether the bytes are already what the workspace stores. */
  readonly exact: boolean;
} {
  const [first, second] = bytes;
  const order =
    first === 0xff && second === 0xfe
      ? 'utf-16le'
      : first === 0xfe && second === 0xff
        ? 'utf-16be'
        : utf16Order(bytes);
  if (order !== null)
    return { text: new TextDecoder(order).decode(bytes), exact: false };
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
