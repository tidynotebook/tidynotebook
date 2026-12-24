/**
 * Checks the parser of the image inspection worker answer.
 *
 * The worker is a separate process, so its output is text that this process
 * did not build. The parser has to accept a complete answer, refuse a
 * measurement that no image can have, and refuse a failure name that the
 * upload handler does not know. A refusal reads as `null`, which the caller
 * turns into the one failure that the person can act on.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import sharp from 'sharp';
import {
  inspectImage,
  parseInspection,
  sandboxOptions,
  setImageCheckObserver,
  type ImageCheckFault,
  type ImageInspectionLimits,
} from './inspect-image.ts';

await test('a complete answer reads back with its measurements', () => {
  assert.deepEqual(
    parseInspection({
      ok: true,
      mediaType: 'image/png',
      width: 1280,
      height: 720,
    }),
    { ok: true, mediaType: 'image/png', width: 1280, height: 720 },
  );
});

await test('a failure keeps its reported name and uses fixed safe text', () => {
  assert.deepEqual(
    parseInspection({
      ok: false,
      error: 'unsupported_media_type',
      reason: 'sharp: /private/image secret-sentinel engine notice',
    }),
    {
      ok: false,
      error: 'unsupported_media_type',
      reason: 'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
    },
  );
});

await test('a failure name the handler does not know becomes invalid image', () => {
  // A newer worker can report a name this release has no answer for. The
  // upload must still tell the person one thing it can act on.
  assert.deepEqual(parseInspection({ ok: false, error: 'exotic_failure' }), {
    ok: false,
    error: 'invalid_image',
    reason:
      'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
  });
});

await test('each worker failure discards engine text, paths and rejected data', () => {
  for (const [error, reason] of [
    ['payload_too_large', 'The image is too large. Use a smaller image.'],
    [
      'unsupported_media_type',
      'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
    ],
    [
      'inconsistent_media_type',
      'The image does not match its file type. Export it as PNG, JPEG, GIF or WebP, then try again.',
    ],
    [
      'invalid_image',
      'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
    ],
  ] as const) {
    for (const supplied of [
      'sharp: Input file has corrupt header: /private/image secret-sentinel',
      { path: '/private/image', secret: 'secret-sentinel' },
      undefined,
    ]) {
      assert.deepEqual(
        parseInspection({ ok: false, error, reason: supplied }),
        {
          ok: false,
          error,
          reason,
        },
      );
    }
  }
  assert.deepEqual(
    parseInspection({
      ok: false,
      error: 'timeout',
      reason: '/private/image secret-sentinel',
    }),
    {
      ok: false,
      error: 'invalid_image',
      reason:
        'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
    },
  );
});

await test('an answer that is not a record is refused', () => {
  for (const value of [null, undefined, 'ok', 5, [], true])
    assert.equal(parseInspection(value), null);
});

await test('an answer without the ok flag is refused', () => {
  assert.equal(parseInspection({ mediaType: 'image/png' }), null);
  assert.equal(parseInspection({ ok: 'true' }), null);
});

await test('a media type outside the accepted list is refused', () => {
  // The worker reports what it decoded. SVG is deliberately not an
  // attachment type, so an answer that names it cannot pass.
  for (const mediaType of ['image/svg+xml', 'application/pdf', ''])
    assert.equal(
      parseInspection({ ok: true, mediaType, width: 10, height: 10 }),
      null,
      mediaType,
    );
});

await test('a measurement that no image can have is refused', () => {
  // Regression: a zero or fractional measurement used to reach the record and
  // be stored as the size of the attachment.
  for (const size of [0, -1, 1.5, Number.NaN, '10', null, undefined]) {
    assert.equal(
      parseInspection({
        ok: true,
        mediaType: 'image/png',
        width: size,
        height: 10,
      }),
      null,
      String(size),
    );
    assert.equal(
      parseInspection({
        ok: true,
        mediaType: 'image/png',
        width: 10,
        height: size,
      }),
      null,
      String(size),
    );
  }
});

await test('an inherited member cannot pass the check', () => {
  const inherited: unknown = Object.create({
    ok: true,
    mediaType: 'image/png',
    width: 10,
    height: 10,
  });
  assert.equal(parseInspection(inherited), null);
});

/** Small real images that the installed native library can read. */
function sampleImage() {
  return sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: { r: 40, g: 60, b: 80 },
    },
  });
}

/** Sends fixture bytes to the real inspection child process. */
async function inspectBytes(
  bytes: Uint8Array,
  mediaType = 'image/png',
  limits?: ImageInspectionLimits,
) {
  const directory = await mkdtemp(join(tmpdir(), 'image-inspection-'));
  try {
    // The file name must not select a format. Upload scratch files have none.
    const path = join(directory, 'image');
    await writeFile(path, bytes);
    return await inspectImage(path, mediaType, limits);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await test('the child permits only the supported filesystem image loaders', async (t) => {
  for (const [format, mediaType] of [
    ['png', 'image/png'],
    ['jpeg', 'image/jpeg'],
    ['gif', 'image/gif'],
    ['webp', 'image/webp'],
  ] as const) {
    await t.test(format, async () => {
      const bytes = await sampleImage().toFormat(format).toBuffer();
      assert.deepEqual(await inspectBytes(bytes, mediaType), {
        ok: true,
        mediaType,
        width: 2,
        height: 2,
      });
    });
  }
});

await test('the child refuses blocked loaders before unsupported metadata is read', async (t) => {
  const heif = await sampleImage().avif().toBuffer();
  const tiff = await sampleImage().tiff().toBuffer();
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>',
  );
  for (const [name, bytes, format] of [
    ['HEIF', heif, 'heif'],
    ['TIFF', tiff, 'tiff'],
    ['SVG', svg, 'svg'],
  ] as const) {
    await t.test(name, async () => {
      // The parent can read each fixture. The restriction belongs to the
      // upload worker, and its refusal occurs during native loader selection.
      assert.equal((await sharp(bytes).metadata()).format, format);
      assert.deepEqual(await inspectBytes(bytes), {
        ok: false,
        error: 'unsupported_media_type',
        reason:
          'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
      });
      assert.equal((await sharp(bytes).metadata()).format, format);
    });
  }
  await t.test(
    'a truncated HEIF header also cannot enter its loader',
    async () => {
      // Keep the complete ftyp box, but remove all image items. The old worker
      // selects HEIF and reports a corrupt native header instead of refusing it.
      assert.equal(heif.subarray(4, 8).toString(), 'ftyp');
      const header = heif.subarray(0, heif.readUInt32BE(0));
      await assert.rejects(sharp(header).metadata(), /corrupt header/);
      const refused = await inspectBytes(header);
      assert.equal(refused.ok, false);
      if (!refused.ok) {
        assert.equal(refused.error, 'unsupported_media_type');
        assert.equal(
          refused.reason,
          'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
        );
      }
    },
  );
});

await test('the child retains animation, MIME checks and pixel limits', async () => {
  const frames = Buffer.alloc(2 * 4 * 3, 40);
  frames.fill(80, 2 * 2 * 3);
  const animated = await sharp(frames, {
    raw: { width: 2, height: 4, channels: 3, pageHeight: 2 },
  })
    .gif()
    .toBuffer();
  assert.equal((await sharp(animated).metadata()).pages, 2);
  assert.deepEqual(await inspectBytes(animated, 'image/gif'), {
    ok: true,
    mediaType: 'image/gif',
    width: 2,
    height: 4,
  });

  const mismatch = await inspectBytes(await sampleImage().jpeg().toBuffer());
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.error, 'inconsistent_media_type');

  const large = await sampleImage().png().toBuffer();
  // A real PNG header is enough to test the metadata pixel limit. No large
  // pixel allocation is needed in the test process.
  large.writeUInt32BE(7000, 16);
  large.writeUInt32BE(7000, 20);
  large.writeUInt32BE(crc32(large.subarray(12, 29)), 29);
  const oversized = await inspectBytes(large);
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.error, 'payload_too_large');
});

await test('unknown bytes are unsupported and a recognized corrupt PNG is invalid', async () => {
  const unknown = await inspectBytes(Buffer.from('This is not an image.'));
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.error, 'unsupported_media_type');
  const corrupt = await inspectBytes(
    Buffer.from('89504e470d0a1a0a0000000d494844', 'hex'),
  );
  assert.equal(corrupt.ok, false);
  if (!corrupt.ok) assert.equal(corrupt.error, 'invalid_image');
  assert.deepEqual(corrupt, {
    ok: false,
    error: 'invalid_image',
    reason:
      'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
  });
});

await test('a child timeout keeps its code and states the correct safe cause', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'image-inspection-'));
  try {
    const path = join(directory, 'image');
    await writeFile(path, await sampleImage().png().toBuffer());
    // The process has not loaded its native library within this limit.
    assert.deepEqual(await inspectImage(path, 'image/png', { timeoutMs: 1 }), {
      ok: false,
      error: 'payload_too_large',
      reason: 'The image check took too long. Use a smaller image.',
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('a missing inspection file cannot expose the local path', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'image-inspection-'));
  try {
    assert.deepEqual(
      await inspectImage(join(directory, 'secret-sentinel'), 'image/png'),
      {
        ok: false,
        error: 'invalid_image',
        reason:
          'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
      },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('a child that cannot start states only that the image is unreadable', async (t) => {
  const faults: ImageCheckFault[] = [];
  setImageCheckObserver((fault) => faults.push(fault));
  t.after(() => setImageCheckObserver(null));
  // The library needs more memory than this before it reads an image.
  assert.deepEqual(
    await inspectBytes(await sampleImage().png().toBuffer(), 'image/png', {
      memoryBytes: 1024 * 1024,
    }),
    {
      ok: false,
      error: 'invalid_image',
      reason:
        'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
    },
  );
  const [fault] = faults;
  assert.equal(faults.length, 1);
  assert.equal(fault?.exitCode, 1);
  assert.equal(fault.signal, null);
  assert.ok(fault.detail.length > 0 && fault.detail.length <= 500);
  assert.ok(!fault.detail.includes('image-inspection-'));
});

await test('an image that needs too much memory is refused as too large', async () => {
  const bytes = await sharp({
    create: { width: 6000, height: 6000, channels: 3, background: 'red' },
  })
    .webp({ effort: 0 })
    .toBuffer();
  const mebibyte = 1024 * 1024;
  assert.deepEqual(
    await inspectBytes(bytes, 'image/webp', { memoryBytes: 64 * mebibyte }),
    {
      ok: false,
      error: 'payload_too_large',
      reason: 'The image is too large. Use a smaller image.',
    },
  );
  assert.deepEqual(await inspectBytes(bytes, 'image/webp'), {
    ok: true,
    mediaType: 'image/webp',
    width: 6000,
    height: 6000,
  });
});

/** Tries one access of each kind, and gives the code of each refusal. */
async function probe(allowed: string, other: string): Promise<unknown> {
  const { readFile, writeFile } = await import('node:fs/promises');
  const { execFileSync } = await import('node:child_process');
  const { connect } = await import('node:net');
  const { parentPort, Worker } = await import('node:worker_threads');
  const code = async (access: () => unknown) => {
    try {
      await access();
      return 'allowed';
    } catch (error) {
      return error instanceof Error && 'code' in error ? error.code : 'failed';
    }
  };
  const answers = {
    image: await code(() => readFile(allowed)),
    otherFile: await code(() => readFile(other)),
    write: await code(() => writeFile(allowed, '')),
    process: await code(() => execFileSync(process.execPath, ['--version'])),
    network: await code(
      () =>
        new Promise((resolve, reject) => {
          connect(1, '127.0.0.1').on('connect', resolve).on('error', reject);
        }),
    ),
    nativeCode: await code(() => {
      process.dlopen({ exports: {} }, allowed);
    }),
    environment: Object.keys(process.env).filter(
      // The system of a Mac and the coverage of a test run add these.
      (name) => !name.startsWith('__') && name !== 'NODE_V8_COVERAGE',
    ),
    thread: await code(() => new Worker('', { eval: true })),
  };
  if (parentPort !== null) {
    parentPort.postMessage(answers);
    return answers;
  }
  const source = `(${probe.toString()})(...${JSON.stringify([allowed, other])})`;
  const inThread = (options: object) =>
    new Promise((resolve, reject) => {
      new Worker(source, { eval: true, ...options })
        .on('message', resolve)
        .on('error', reject);
    });
  process.stdout.write(
    JSON.stringify([
      answers,
      await inThread({}),
      await inThread({ execArgv: [] }),
    ]),
  );
  return answers;
}

await test('the child and its threads reach the image and nothing else', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'image-inspection-'));
  try {
    const image = join(directory, 'image');
    const other = join(directory, 'other');
    await writeFile(image, 'image');
    await writeFile(other, 'other');
    const output = execFileSync(
      process.execPath,
      [
        ...sandboxOptions(image),
        '--eval',
        `const probe = ${probe.toString()}; void probe(...${JSON.stringify([image, other])});`,
      ],
      { encoding: 'utf8', env: {}, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const expected = {
      image: 'allowed',
      otherFile: 'ERR_ACCESS_DENIED',
      write: 'ERR_ACCESS_DENIED',
      process: 'ERR_ACCESS_DENIED',
      network: 'ERR_ACCESS_DENIED',
      nativeCode: 'ERR_DLOPEN_DISABLED',
      environment: [],
      thread: 'ERR_ACCESS_DENIED',
    };
    assert.deepEqual(JSON.parse(output), [
      { ...expected, thread: 'allowed' },
      expected,
      expected,
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
