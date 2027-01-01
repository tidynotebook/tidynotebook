import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import test from 'node:test';
import sharp from 'sharp';
import { cleanedPicture, type PictureFault } from './cleaned-picture.ts';

const place = 'SECRET-PLACE';
const width = 97;
const height = 61;
const pixels = Uint8Array.from(
  { length: width * height * 3 },
  (_, index) => (index * 7 + (index >> 5) * 13) % 256,
);
const drawing = () =>
  sharp(pixels, { raw: { width, height, channels: 3 } })
    .withExif({ IFD0: { Copyright: place }, IFD3: { GPSLatitudeRef: 'N' } })
    .withXmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/">${place}</x:xmpmeta>`)
    .withIccProfile('p3')
    .withMetadata({ orientation: 6 });

const formats = {
  JPEG: () => drawing().jpeg({ progressive: true }),
  PNG: () => drawing().png(),
  WebP: () => drawing().webp(),
  'lossless WebP': () => drawing().webp({ lossless: true }),
};

async function cleaned(bytes: Buffer) {
  const faults: PictureFault[] = [];
  const parts = Array.from(
    { length: Math.ceil(bytes.length / 1000) },
    (_, index) => bytes.subarray(index * 1000, (index + 1) * 1000),
  );
  const clean = await buffer(
    cleanedPicture(Readable.from(parts), (fault) => faults.push(fault)),
  );
  return { clean, faults };
}

for (const [name, draw] of Object.entries(formats))
  await test(`a published ${name} shows the same picture without its private data`, async () => {
    const bytes = await draw().toBuffer();
    assert.ok(bytes.includes(place));
    const { clean, faults } = await cleaned(bytes);
    assert.deepEqual(faults, []);
    assert.equal(clean.length, bytes.length);
    assert.ok(!clean.includes(place));
    const facts = await sharp(clean).metadata();
    assert.equal(facts.orientation, 6);
    assert.equal(facts.xmp, undefined);
    assert.ok(facts.icc);
    assert.deepEqual(
      await sharp(clean).autoOrient().raw().toBuffer(),
      await sharp(bytes).autoOrient().raw().toBuffer(),
    );
  });

await test('a read that stops ends the answer, and a lost reader ends the read', async () => {
  const failing = new Readable({ read() {} });
  const answer = buffer(cleanedPicture(failing, assert.fail));
  failing.destroy(new Error('lost'));
  await assert.rejects(answer, /lost/);

  const source = new Readable({ read() {} });
  const clean = cleanedPicture(source, assert.fail);
  clean.on('error', () => undefined);
  clean.destroy();
  await new Promise((resolve) => source.once('close', resolve));
  assert.ok(source.destroyed);
});
