/** Runs inside the built runner with no network access. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdtemp,
  readFile,
  realpath,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

/** @param {unknown} value @returns {Record<string, unknown>} */
function record(value) {
  assert.ok(
    value !== null && typeof value === 'object' && !Array.isArray(value),
  );
  return Object.fromEntries(Object.entries(value));
}
/** @param {unknown} value */
function rows(value) {
  assert.ok(Array.isArray(value));
  return value.map(record);
}
/** @param {unknown} value */
function text(value) {
  assert.equal(typeof value, 'string');
  return String(value);
}
/** @param {string} file */
async function json(file) {
  return record(JSON.parse(await readFile(file, 'utf8')));
}
assert.equal(process.platform, 'linux');
assert.equal(process.getuid?.(), 10001);
assert.ok(['x64', 'arm64'].includes(process.arch));
const arch = process.arch;
const require = createRequire('/app/server/package.json');
/** @type {unknown} */
const sharp = require('sharp');
assert.ok(typeof sharp === 'function' && 'versions' in sharp);
const native = await json('/app/licenses/sharp-source/manifest.json');
const sharpRequire = createRequire(require.resolve('sharp'));
const libvipsPackage = `@img/sharp-libvips-linux-${arch}`;
const addonPackage = `@img/sharp-linux-${arch}`;
const addonManifest = await json(
  sharpRequire.resolve(`${addonPackage}/package`),
);
const libvipsManifest = await json(
  sharpRequire.resolve(`${libvipsPackage}/package`),
);
assert.equal(addonManifest.name, addonPackage);
assert.equal(addonManifest.version, native.sharpVersion);
assert.equal(libvipsManifest.name, libvipsPackage);
assert.equal(libvipsManifest.version, native.libvipsPackageVersion);
for (const manifest of [addonManifest, libvipsManifest]) {
  assert.deepEqual(manifest.os, ['linux']);
  assert.deepEqual(manifest.cpu, [arch]);
  assert.deepEqual(manifest.libc, ['glibc']);
}
const versions = record(native.versions);
const installedVersions = await json(
  sharpRequire.resolve(`${libvipsPackage}/versions`),
);
assert.deepEqual(installedVersions, versions);
const runtimeVersions = record(sharp.versions);
assert.equal(runtimeVersions.sharp, native.sharpVersion);
for (const [name, version] of Object.entries(versions))
  assert.equal(runtimeVersions[name], version, name);
assert.equal(versions.heif, '1.23.7');
assert.equal(versions.png, '1.6.59');
assert.equal(versions.expat, '2.11.0');

const addonFiles = Object.keys(require.cache).filter((file) =>
  file.endsWith('.node'),
);
const addon = join(
  dirname(sharpRequire.resolve(`${addonPackage}/package`)),
  'lib',
  `sharp-linux-${arch}-${text(native.sharpVersion)}.node`,
);
assert.deepEqual(addonFiles, [addon]);
assert.deepEqual(require(addon).libvipsVersion(), {
  semver: versions.vips,
  isGlobal: false,
  isWasm: false,
});
const libvips = sharpRequire.resolve(`${libvipsPackage}/binary`);
const loaded = record(process.report.getReport());
assert.ok(Array.isArray(loaded.sharedObjects));
assert.deepEqual(
  await Promise.all(
    loaded.sharedObjects
      .filter((file) => file.includes('/libvips-cpp.so.'))
      .map((file) => realpath(file)),
  ),
  [libvips],
);
const binaryHashes = record(record(native.binaries)[arch]);
assert.equal(
  createHash('sha256')
    .update(await readFile(addon))
    .digest('hex'),
  binaryHashes.addonSha256,
);
const libvipsBytes = await readFile(libvips);
assert.equal(
  createHash('sha256').update(libvipsBytes).digest('hex'),
  binaryHashes.libvipsSha256,
);
const links = execFileSync('ldd', [addon], { encoding: 'utf8' });
assert.ok(!links.includes('not found'), links);
const linkedLibvips = links.match(/libvips-cpp\.so\.\S+ => (\S+)/)?.[1];
assert.ok(linkedLibvips, links);
assert.equal(await realpath(linkedLibvips), libvips);
for (const item of await readdir('/app/server/node_modules', {
  recursive: true,
  withFileTypes: true,
})) {
  if (!item.isFile()) continue;
  const file = join(item.parentPath, item.name);
  if (/sharp.*\.node$/.test(item.name))
    assert.equal(await realpath(file), addon);
  if (/^libvips.*\.so(?:\.|$)/.test(item.name))
    assert.equal(await realpath(file), libvips);
}

assert.ok(!(await readdir('/app/licenses')).includes('core-source.tar.gz'));
for (const folder of ['sharp-source', 'base-source', 'runner-source']) {
  const manifest = await json(`/app/licenses/${folder}/manifest.json`);
  const files = await readdir(`/app/licenses/${folder}`);
  assert.ok(rows(manifest.sources).length > 0);
  for (const row of rows(manifest.sources)) {
    const file = text(row.file);
    if (!['GPL-3.0.txt', 'LGPL-3.0.txt'].includes(file))
      assert.ok(!files.includes(file), file);
  }
}
const sharpSource = '/app/licenses/sharp-source';
for (const [file, title] of [
  ['LGPL-3.0.txt', 'GNU LESSER GENERAL PUBLIC LICENSE'],
  ['GPL-3.0.txt', 'GNU GENERAL PUBLIC LICENSE'],
]) {
  assert.ok((await readFile(join(sharpSource, file), 'utf8')).includes(title));
}
const sourceFiles = rows(native.sources).map((row) => text(row.file));
assert.ok(sourceFiles.includes(`sharp-${text(native.sharpVersion)}.tgz`));
assert.ok(sourceFiles.some((file) => file.startsWith('sharp-libvips-')));
assert.ok(sourceFiles.some((file) => file.endsWith('.patch')));
assert.ok(sourceFiles.some((file) => file.endsWith('.crate')));
const nativeInventory = await json('/app/licenses/inventory.json');
for (const name of [addonPackage, libvipsPackage]) {
  const entry = rows(nativeInventory.packages).find((row) => row.name === name);
  assert.ok(entry, name);
  assert.ok(rows(entry.notices).length, name);
}
const libvipsNotice = rows(nativeInventory.packages).find(
  (row) => row.name === libvipsPackage,
);
assert.ok(libvipsNotice);
assert.ok(
  rows(libvipsNotice.notices).some((notice) =>
    text(notice.text).includes('Mozilla Public License 1.1'),
  ),
);
const original = await json('/app/licenses/base-source/original-binaries.json');
const runner = await json('/app/licenses/runner-source/manifest.json');
const base = await json('/app/licenses/base-source/manifest.json');
assert.equal(original.image, base.image);
assert.equal(runner.image, base.image);
assert.equal(process.versions.node, base.nodeVersion);
const expected = new Map(
  rows(original.packages).map((row) => [text(row.name), row]),
);
for (const row of rows(runner.binaries)) {
  assert.ok(expected.has(text(row.name)));
  expected.set(text(row.name), row);
}
const installed = execFileSync(
  'dpkg-query',
  [
    '-W',
    '-f=${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n',
  ],
  { encoding: 'utf8' },
)
  .trim()
  .split('\n');
assert.equal(installed.length, expected.size);
for (const line of installed) {
  const [binary, version, sourcePackage, sourceVersion] = line.split('\t');
  assert.deepEqual(expected.get(binary), {
    name: binary,
    version,
    sourcePackage,
    sourceVersion,
  });
  assert.ok(
    rows(base.packages).some(
      (row) => row.name === sourcePackage && row.version === sourceVersion,
    ) ||
      rows(runner.packages).some(
        (row) => row.name === sourcePackage && row.version === sourceVersion,
      ),
  );
}
for (const folder of [
  '/app/licenses',
  '/app/licenses/base-npm',
  '/app/web/dist/web/licenses',
]) {
  const inventory = await json(`${folder}/inventory.json`);
  const combined = await readFile(`${folder}/THIRD-PARTY-NOTICES.txt`, 'utf8');
  assert.ok(rows(inventory.packages).length > 0);
  for (const row of rows(inventory.packages)) {
    assert.ok(rows(row.notices).length > 0, row.name);
    for (const notice of rows(row.notices)) {
      assert.ok(text(notice.text).trim().length > 0, row.name);
      assert.ok(combined.includes(text(notice.text)), row.name);
    }
  }
}
process.stdout.write(
  JSON.stringify({
    architecture: arch,
    sharp: native.sharpVersion,
    libvips: native.libvipsPackageVersion,
    versions,
    binaryHashes,
  }) + '\n',
);
process.stdout.write(`Distribution metadata and notices pass: linux/${arch}\n`);

// Exercise the production image inspection worker.
const inspection = record(
  await import('/app/server/dist/jobs/inspect-image.js'),
);
const inspectImage = inspection.inspectImage;
assert.ok(typeof inspectImage === 'function');
const scratch = await mkdtemp(join(tmpdir(), 'native-image-proof-'));
const sample = () =>
  sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: { r: 40, g: 60, b: 80 },
    },
  });
async function inspect(bytes, mediaType = 'image/png') {
  const file = join(scratch, 'image');
  await writeFile(file, bytes);
  return inspectImage(file, mediaType);
}
try {
  for (const format of ['png', 'jpeg', 'gif', 'webp']) {
    assert.deepEqual(
      await inspect(
        await sample().toFormat(format).toBuffer(),
        `image/${format}`,
      ),
      { ok: true, mediaType: `image/${format}`, width: 2, height: 2 },
    );
  }
  for (const bytes of [
    await sample().avif().toBuffer(),
    await sample().tiff().toBuffer(),
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"></svg>',
    ),
  ]) {
    assert.equal((await inspect(bytes)).error, 'unsupported_media_type');
  }
  const pixels = Buffer.alloc(2 * 4 * 3, 40);
  pixels.fill(80, 2 * 2 * 3);
  for (const format of ['gif', 'webp']) {
    const frames = Buffer.from(
      await sharp(pixels, {
        raw: { width: 2, height: 4, channels: 3, pageHeight: 2 },
      })
        .toFormat(format)
        .toBuffer(),
    );
    assert.equal((await sharp(frames, { animated: true }).metadata()).pages, 2);
    assert.deepEqual(await inspect(frames, `image/${format}`), {
      ok: true,
      mediaType: `image/${format}`,
      width: 2,
      height: 4,
    });
  }
  const large = Buffer.from(
    await sharp({
      create: {
        width: 10_000,
        height: 4_000,
        channels: 3,
        background: 'white',
      },
    })
      .png()
      .toBuffer(),
  );
  assert.deepEqual(await inspect(large), {
    ok: true,
    mediaType: 'image/png',
    width: 10_000,
    height: 4_000,
  });
  assert.equal(
    (await inspect(await sample().jpeg().toBuffer())).error,
    'inconsistent_media_type',
  );
  assert.equal(
    (await inspect(Buffer.from('89504e470d0a1a0a0000000d494844', 'hex'))).error,
    'invalid_image',
  );
  // Run a new process so it must load the library from the replacement path.
  const replacement = join(scratch, 'modified-libvips.so');
  await writeFile(
    replacement,
    Buffer.concat([libvipsBytes, Buffer.from('replacement proof')]),
  );
  const originalLibrary = `${libvips}.original`;
  await rename(libvips, originalLibrary);
  try {
    await symlink(replacement, libvips);
    execFileSync(process.execPath, [
      '--input-type=module',
      '-e',
      `
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire('/app/server/package.json')('sharp');
const [replacement] = process.argv.slice(1);
assert.ok(process.report.getReport().sharedObjects.some(
  (file) => file.includes('/libvips-cpp.so.') && realpathSync(file) === replacement
));
const { info } = await sharp({
  create: { width: 2, height: 2, channels: 3, background: 'black' },
}).resize(1, 1).png().toBuffer({ resolveWithObject: true });
assert.equal(info.width, 1);
assert.equal(info.height, 1);
      `,
      replacement,
    ]);
  } finally {
    await rename(originalLibrary, libvips);
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
process.stdout.write(
  `Image worker formats, limits and libvips replacement pass: linux/${arch}\n`,
);
