/**
 * MD5, which the browser does not have. Evernote names each file of a note by
 * it. It finds a file and protects nothing.
 */
const shifts = [
  [7, 12, 17, 22],
  [5, 9, 14, 20],
  [4, 11, 16, 23],
  [6, 10, 15, 21],
] as const;
const constants = Int32Array.from(
  { length: 64 },
  (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32) | 0,
);
const rotations = Uint8Array.from(
  { length: 64 },
  (_, index) => shifts[index >> 4]?.[index % 4] ?? 0,
);

export function md5(bytes: Uint8Array): string {
  const padded = new Uint8Array(((bytes.length + 72) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, bytes.length * 8, true);
  view.setUint32(padded.length - 4, Math.floor(bytes.length / 2 ** 29), true);
  const words = new Int32Array(16);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let start = 0; start < padded.length; start += 64) {
    for (let index = 0; index < 16; index += 1)
      words[index] = view.getInt32(start + index * 4, true);
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let index = 0; index < 64; index += 1) {
      let mixed: number;
      let word: number;
      if (index < 16) {
        mixed = (b & c) | (~b & d);
        word = index;
      } else if (index < 32) {
        mixed = (d & b) | (~d & c);
        word = (5 * index + 1) % 16;
      } else if (index < 48) {
        mixed = b ^ c ^ d;
        word = (3 * index + 5) % 16;
      } else {
        mixed = c ^ (b | ~d);
        word = (7 * index) % 16;
      }
      const sum =
        (a + mixed + (constants[index] ?? 0) + (words[word] ?? 0)) | 0;
      const turn = rotations[index] ?? 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << turn) | (sum >>> (32 - turn)))) | 0;
    }
    a0 = (a0 + a) | 0;
    b0 = (b0 + b) | 0;
    c0 = (c0 + c) | 0;
    d0 = (d0 + d) | 0;
  }
  const result = new DataView(new ArrayBuffer(16));
  for (const [index, word] of [a0, b0, c0, d0].entries())
    result.setInt32(index * 4, word, true);
  return Array.from(new Uint8Array(result.buffer), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
