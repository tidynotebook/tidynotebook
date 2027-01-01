/** The CRC-32 of ZIP and PNG, over one table of the reflected polynomial. */
const table = /* @__PURE__ */ Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1)
    value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

/** `start` is the checksum of the bytes before these ones. */
export function crc32(bytes: Uint8Array, start = 0): number {
  let crc = start ^ 0xffffffff;
  for (const byte of bytes)
    crc = (table[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
