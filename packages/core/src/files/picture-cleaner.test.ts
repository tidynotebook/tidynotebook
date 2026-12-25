import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32 } from './crc32.ts';
import { cleanPicture, createPictureCleaner } from './picture-cleaner.ts';

const secret = 'SECRET-PLACE';
const text = (value: string) =>
  Uint8Array.from(value, (letter) => letter.charCodeAt(0));
const join = (...parts: (Uint8Array | readonly number[])[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((part) => [...part]));
const number = (value: number, bytes: number, isLittle = false): number[] => {
  const digits = Array.from(
    { length: bytes },
    (_, index) => Math.floor(value / 256 ** index) % 256,
  );
  return isLittle ? digits : digits.reverse();
};

/** An EXIF part with a name before the rotation, and more text after it. */
const tiff = (rotation: number, isLittle: boolean): Uint8Array => {
  const n = (value: number, bytes: number) => number(value, bytes, isLittle);
  return join(
    text(isLittle ? 'II' : 'MM'),
    n(42, 2),
    n(8, 4),
    n(2, 2),
    [...n(0x010f, 2), ...n(2, 2), ...n(12, 4), ...n(38, 4)],
    [...n(0x0112, 2), ...n(3, 2), ...n(1, 4), ...n(rotation, 2), 0, 0],
    n(0, 4),
    text(secret),
  );
};
/** What stays of an EXIF part. */
const onlyRotation = (rotation: number): Uint8Array =>
  join(
    text('MM'),
    number(42, 2),
    number(8, 4),
    number(1, 2),
    number(0x0112, 2),
    number(3, 2),
    number(1, 4),
    [0, rotation, 0, 0],
    number(0, 4),
  );

const segment = (marker: number, body: Uint8Array): Uint8Array =>
  join([0xff, marker], number(body.length + 2, 2), body);
const jpegOf = (rotation: number, isLittle = false): Uint8Array =>
  join(
    [0xff, 0xd8],
    segment(0xe0, join(text('JFIF\0'), [1, 2, 0, 0, 1, 0, 1, 1, 1, 7, 8, 9])),
    segment(0xe1, join(text('Exif\0\0'), tiff(rotation, isLittle))),
    segment(0xe1, text(`http://ns.adobe.com/xap/1.0/\0${secret}`)),
    segment(0xe2, text('ICC_PROFILE\0colors')),
    segment(0xe2, text(`MPF\0${secret}`)),
    segment(0xed, text(`Photoshop 3.0\0${secret}`)),
    segment(0xee, join(text('Adobe'), [0, 100, 0, 0, 0, 0, 1])),
    segment(0xfe, text(secret)),
    text('gap'),
    segment(0xdb, text('table')),
    [0xff, 0xff],
    segment(0xda, text('scan')),
    [1, 2, 0xff, 0, 3, 0xff, 0xd0, 4],
    segment(0xe1, text(secret)),
    segment(0xda, text('scan')),
    [5, 6, 0xff, 0xd9],
    text(`${secret} a second picture and a film`),
  );

const chunk = (type: string, body: Uint8Array): Uint8Array => {
  const named = join(text(type), body);
  return join(number(body.length, 4), named, number(crc32(named), 4));
};
const pngOf = (rotation: number): Uint8Array =>
  join(
    text('\x89PNG\r\n\x1a\n'),
    chunk('IHDR', text('size of image')),
    chunk('tEXt', text(`Comment\0${secret}`)),
    chunk('iTXt', text(`XML:com.adobe.xmp\0${secret}`)),
    chunk('zTXt', text(secret)),
    chunk('eXIf', tiff(rotation, true)),
    chunk('prVt', text(secret.repeat(9000))),
    chunk('IDAT', text('pixels')),
    chunk('IEND', text('')),
    text(secret),
  );

const riff = (type: string, body: Uint8Array): Uint8Array =>
  join(
    text(type),
    number(body.length, 4, true),
    body,
    body.length % 2 === 0 ? [] : [0],
  );
const webpOf = (rotation: number): Uint8Array => {
  const body = join(
    riff('VP8X', Uint8Array.from([0x3e, 0, 0, 0, 1, 0, 0, 1, 0, 0])),
    riff('ICCP', text('colors')),
    riff('ANIM', text('repeat')),
    riff(
      'ANMF',
      join(
        text('sixteen of frame'),
        riff('VP8 ', text('odd')),
        riff('META', text(secret)),
      ),
    ),
    riff('EXIF', tiff(rotation, false)),
    riff('XMP ', text(`${secret}!`)),
  );
  return join(
    text('RIFF'),
    number(body.length + 4, 4, true),
    text('WEBP'),
    body,
    text(secret),
  );
};

const blocks = (body: Uint8Array): Uint8Array => join([body.length], body, [0]);
const gifOf = (): Uint8Array =>
  join(
    text('GIF89a'),
    [1, 0, 1, 0, 0x80, 0, 0],
    text('colors'),
    [0x21, 0xff, 11],
    text('NETSCAPE2.0'),
    blocks(Uint8Array.from([1, 0, 0])),
    [0x21, 0xff, 11],
    text('XMP DataXMP'),
    blocks(text(secret)),
    [0x21, 0xfe],
    blocks(text(secret)),
    [0x21, 0xf9],
    blocks(Uint8Array.from([0, 1, 0, 0])),
    [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2],
    blocks(text('pixels')),
    [0x3b],
    text(secret),
  );

const pictures: Readonly<Record<string, Uint8Array>> = {
  JPEG: jpegOf(6),
  PNG: pngOf(6),
  WebP: webpOf(6),
  GIF: gifOf(),
};
const stringOf = (bytes: Uint8Array | null): string =>
  Array.from(bytes ?? [], (byte) => String.fromCharCode(byte)).join('');
const clean = (bytes: Uint8Array): string => stringOf(cleanPicture(bytes));

/** The same numbers in each run. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

function inParts(bytes: Uint8Array, next: (below: number) => number) {
  const cleaner = createPictureCleaner();
  let all = '';
  for (let at = 0; at < bytes.length;) {
    const size = 1 + next(40);
    all += stringOf(cleaner.push(bytes.subarray(at, at + size)));
    at += size;
  }
  return { all: all + stringOf(cleaner.end()), fault: cleaner.fault() };
}

for (const [name, bytes] of Object.entries(pictures)) {
  await test(`a ${name} loses its private data and keeps its size`, () => {
    const before = stringOf(bytes);
    const after = clean(bytes);
    assert.ok(before.includes(secret));
    assert.ok(!after.includes('SECRET'));
    assert.equal(after.length, before.length);
    for (const kept of name === 'JPEG'
      ? ['JFIF', 'ICC_PROFILE\0colors', 'Adobe', 'table', '\x01\x02\xff\0\x03']
      : name === 'PNG'
        ? ['size of image', 'pixels', 'IEND']
        : name === 'WebP'
          ? ['colors', 'repeat', 'sixteen of frame', 'odd']
          : ['colors', 'NETSCAPE2.0', 'pixels', ';'])
      assert.ok(after.includes(kept), kept);
  });

  await test(`a ${name} that arrives in small parts is the same`, () => {
    const whole = clean(bytes);
    const next = randomFrom(7);
    for (let run = 0; run < 20; run += 1)
      assert.deepEqual(inParts(bytes, next), { all: whole, fault: null });
  });

  await test(`a ${name} that is cut or damaged ends with its size`, () => {
    const next = randomFrom(11);
    for (let run = 0; run < 400; run += 1) {
      const damaged = bytes.slice(0, 12 + next(bytes.length - 12));
      assert.ok(!clean(damaged).includes('SECRET'));
      for (let change = 0; change < 1 + (run % 8); change += 1)
        damaged[12 + next(Math.max(1, damaged.length - 12))] = next(256);
      assert.equal(inParts(damaged, next).all.length, damaged.length);
    }
  });

  await test(`random bytes after the start of a ${name} end too`, () => {
    const next = randomFrom(13);
    for (let run = 0; run < 100; run += 1) {
      const noise = Uint8Array.from({ length: 3000 }, () =>
        next(4) === 0 ? 0xff : next(256),
      );
      noise.set(bytes.subarray(0, 12));
      assert.equal(inParts(noise, next).all.length, noise.length);
    }
  });
}

await test('only the rotation stays of the EXIF data', () => {
  const kept = stringOf(onlyRotation(6));
  for (const bytes of [jpegOf(6), jpegOf(6, true), pngOf(6), webpOf(6)])
    assert.ok(clean(bytes).includes(kept));
  assert.ok(clean(jpegOf(9)).includes(stringOf(onlyRotation(1))));
});

await test('each part of a clean PNG has the right checksum', () => {
  const bytes = cleanPicture(pngOf(3));
  assert.ok(bytes);
  const view = new DataView(bytes.buffer);
  const types: string[] = [];
  for (let at = 8; types.at(-1) !== 'IEND';) {
    const length = view.getUint32(at);
    const named = bytes.subarray(at + 4, at + 8 + length);
    types.push(stringOf(named.subarray(0, 4)));
    assert.equal(view.getUint32(at + 8 + length), crc32(named));
    at += 12 + length;
  }
  assert.deepEqual(types, [
    'IHDR',
    'voId',
    'voId',
    'voId',
    'eXIf',
    'voId',
    'IDAT',
    'IEND',
  ]);
});

await test('a WebP does not announce the XMP part that it lost', () => {
  assert.equal(cleanPicture(webpOf(1))?.[20], 0x3a);
});

await test('bytes that are no known picture do not go out', () => {
  assert.equal(cleanPicture(text(`<svg>${secret}</svg>`)), null);
  assert.equal(cleanPicture(text('GIF')), null);
  const { all, fault } = inParts(text(`BM${secret.repeat(9)}`), randomFrom(3));
  assert.match(all, /^\0+$/);
  assert.equal(fault, 'unknown');
});

await test('a file of very many empty parts ends early', () => {
  const faultOf = (count: number) => {
    const parts = new Uint8Array(count * 4);
    for (let at = 0; at < parts.length; at += 4)
      parts.set([0xff, 0xdb, 0, 2], at);
    parts.set([0xff, 0xd8, 0xff, 0xff]);
    const cleaner = createPictureCleaner();
    assert.equal(cleaner.push(parts).length, parts.length);
    return cleaner.fault();
  };
  assert.equal(faultOf(90_000), null);
  assert.equal(faultOf(110_000), 'broken');
});

await test('a rotation that a browser ignores does not turn the picture', () => {
  const rotated = (type: number, count: number, end = 4) =>
    join(
      text('MM'),
      number(42, 2),
      number(8, 4),
      number(1, 2),
      number(0x0112, 2),
      number(type, 2),
      number(count, 4),
      type === 4 ? number(6, 4) : [0, 6, 0, 0],
      number(0, end),
    );
  const partOf = (block: Uint8Array) =>
    clean(join([0xff, 0xd8], segment(0xe1, join(text('Exif\0\0'), block))));
  const turned = stringOf(onlyRotation(6)).slice(0, 22);
  const upright = stringOf(onlyRotation(1)).slice(0, 22);
  assert.ok(partOf(rotated(3, 1)).includes(turned));
  assert.ok(partOf(rotated(3, 1, 0)).endsWith(turned));
  assert.ok(partOf(rotated(3, 2)).includes(upright));
  assert.ok(partOf(rotated(4, 1)).includes(upright));
});

await test('a part that is too short to state its size does not end a JPEG', () => {
  for (const size of [0, 1]) {
    const { all, fault } = inParts(
      join(
        [0xff, 0xd8, 0xff, 0xfe, 0, size],
        text(secret),
        segment(0xdb, text('table')),
        [0xff, 0xd9],
      ),
      randomFrom(5),
    );
    assert.equal(fault, null);
    assert.ok(all.startsWith('\xff\xd8\xff\xfe\0\x02\0'));
    assert.ok(all.includes('table') && !all.includes('SECRET'));
  }
});

await test('a part that no browser reads ends the picture', () => {
  const broken = join(
    [0xff, 0xd8],
    segment(0xdb, text('table')),
    [0xff, 0xdb, 0, 1],
    text(secret),
  );
  const { all, fault } = inParts(broken, randomFrom(5));
  assert.equal(fault, 'broken');
  assert.ok(all.includes('table') && !all.includes('SECRET'));
});
