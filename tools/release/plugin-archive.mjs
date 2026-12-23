/**
 * The ZIP archive of the OpenAI plugin package.
 *
 * Each entry is stored without compression, with a fixed time and the Unix
 * mode of a regular file. So the same files always give the same bytes, and a
 * reader never has to guess the type of an entry.
 *
 * The check follows the archive rules of
 * https://developers.openai.com/plugins/deploy/submission-errors
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { crc32 } from 'node:zlib';
import { record } from '../workspace.mjs';

const localSignature = 0x0403_4b50;
const centralSignature = 0x0201_4b50;
const endSignature = 0x0605_4b50;
const localLength = 30;
const centralLength = 46;
const endLength = 22;
const zipVersion = 20;
const madeByUnix = (3 << 8) | zipVersion;
const utf8Names = 0x0800;
const stored = 0;
/** 1980-01-01, the earliest date that the format can record. */
const fixedDate = (1 << 5) | 1;
const fileTypeMask = 0o170000;
const regularFile = 0o100000;
const regularFileMode = regularFile | 0o644;

/** @param {ReadonlyMap<string, Buffer>} files Content by archive path. */
export function writeArchive(files) {
  /** @type {Buffer[]} */
  const entries = [];
  /** @type {Buffer[]} */
  const directory = [];
  let offset = 0;
  for (const path of [...files.keys()].sort()) {
    const content = files.get(path) ?? Buffer.alloc(0);
    const name = Buffer.from(path, 'utf8');
    const checksum = crc32(content);

    const local = Buffer.alloc(localLength);
    local.writeUInt32LE(localSignature, 0);
    local.writeUInt16LE(zipVersion, 4);
    local.writeUInt16LE(utf8Names, 6);
    local.writeUInt16LE(stored, 8);
    local.writeUInt16LE(fixedDate, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(content.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(name.length, 26);
    entries.push(local, name, content);

    const central = Buffer.alloc(centralLength);
    central.writeUInt32LE(centralSignature, 0);
    central.writeUInt16LE(madeByUnix, 4);
    central.writeUInt16LE(zipVersion, 6);
    central.writeUInt16LE(utf8Names, 8);
    central.writeUInt16LE(stored, 10);
    central.writeUInt16LE(fixedDate, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(content.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((regularFileMode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    offset += localLength + name.length + content.length;
  }
  const centralDirectory = Buffer.concat(directory);
  const end = Buffer.alloc(endLength);
  end.writeUInt32LE(endSignature, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...entries, centralDirectory, end]);
}

/**
 * Reads an archive of `writeArchive`.
 *
 * @param {Buffer} archive
 * @returns {{ path: string; mode: number; content: Buffer }[]}
 */
export function readArchive(archive) {
  const end = archive.length - endLength;
  assert.ok(
    end >= 0 && archive.readUInt32LE(end) === endSignature,
    'The archive has no end record.',
  );
  const entries = [];
  let at = archive.readUInt32LE(end + 16);
  for (let left = archive.readUInt16LE(end + 10); left > 0; left -= 1) {
    assert.equal(archive.readUInt32LE(at), centralSignature);
    const nameLength = archive.readUInt16LE(at + 28);
    const path = archive.toString(
      'utf8',
      at + centralLength,
      at + centralLength + nameLength,
    );
    assert.equal(
      archive.readUInt16LE(at + 10),
      stored,
      `${path} is compressed.`,
    );
    const local = archive.readUInt32LE(at + 42);
    assert.equal(archive.readUInt32LE(local), localSignature);
    const start = local + localLength + archive.readUInt16LE(local + 26);
    assert.equal(
      archive.toString('utf8', local + localLength, start),
      path,
      `${path} has a different name in its local header.`,
    );
    const content = archive.subarray(
      start,
      start + archive.readUInt32LE(at + 24),
    );
    assert.equal(
      crc32(content),
      archive.readUInt32LE(at + 16),
      `${path} is damaged.`,
    );
    entries.push({ path, mode: archive.readUInt32LE(at + 38) >>> 16, content });
    at += centralLength + nameLength;
  }
  assert.equal(at, end, 'The archive directory is damaged.');
  return entries;
}

const packagePath =
  /^(?:\.codex-plugin\/plugin\.json|\.mcp\.json|(?:assets|skills)\/.+)$/;

/**
 * Refuses an archive that is not one plugin folder in the Codex format, and
 * returns the files of that folder by their path in it.
 *
 * @param {Buffer} archive
 */
export function checkPluginArchive(archive) {
  const entries = readArchive(archive);
  /** @type {Map<string, Buffer>} */
  const files = new Map();
  const seen = new Set();
  const folders = new Set();
  for (const { path, mode, content } of entries) {
    assert.equal(
      mode & fileTypeMask,
      regularFile,
      `${path} is not a regular file.`,
    );
    const [folder, ...rest] = path.split('/');
    assert.ok(
      rest.length > 0 &&
        !/[\\\p{Cc}]/u.test(path) &&
        [folder, ...rest].every(
          (part) =>
            part !== undefined &&
            part !== '' &&
            part !== '.' &&
            part !== '..' &&
            part.trim() === part,
        ),
      `${path} is not a plain relative path in a plugin folder.`,
    );
    const key = path.normalize('NFC').toLowerCase();
    assert.ok(!seen.has(key), `${path} occurs twice.`);
    seen.add(key);
    folders.add(folder);
    const inner = rest.join('/');
    assert.match(inner, packagePath, `${path} does not belong in the package.`);
    files.set(inner, content);
  }
  assert.equal(
    folders.size,
    1,
    'The archive must hold exactly one plugin folder.',
  );

  const manifestFile = files.get('.codex-plugin/plugin.json');
  assert.ok(manifestFile, 'The archive has no .codex-plugin/plugin.json.');
  const manifest = record(JSON.parse(manifestFile.toString('utf8')));
  assert.ok(
    folders.has(manifest.name),
    'The plugin folder and the plugin name are different.',
  );
  assert.equal(manifest.skills, './skills/');
  assert.equal(manifest.mcpServers, './.mcp.json');
  assert.ok(files.has('.mcp.json'), 'The archive has no .mcp.json.');
  assert.ok(
    [...files.keys()].some((path) => /^skills\/[^/]+\/SKILL\.md$/.test(path)),
    'The archive has no skill.',
  );
  const listing = record(manifest.interface);
  for (const field of [
    'logo',
    'composerIcon',
    'logoDark',
    'composerIconDark',
  ]) {
    const path = listing[field];
    assert.ok(
      typeof path === 'string' &&
        path.startsWith('./') &&
        files.has(path.slice(2)),
      `interface.${field} must name a file of the package with a ./ path.`,
    );
  }
  return files;
}
