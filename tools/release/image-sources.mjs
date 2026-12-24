/** Write source directions from the image's binary inventories. */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readJson, record } from '../workspace.mjs';

const repository = 'https://github.com/tidynotebook/tidynotebook';
const snapshot = 'https://snapshot.debian.org/package/';

/** @param {string} folder @param {string} [commit] */
async function writeImageSources(folder, commit = '') {
  if (commit !== '' && !/^[a-f0-9]{40}$/.test(commit))
    throw new Error('SOURCE_COMMIT must be a full Git commit SHA.');
  const { sharpSourceCommit, libvipsSourceCommit, versions } = await readJson(
    join(folder, 'sharp-binaries.json'),
  );
  const { vips } = record(versions);
  if (
    typeof sharpSourceCommit !== 'string' ||
    typeof libvipsSourceCommit !== 'string' ||
    typeof vips !== 'string'
  )
    throw new Error('The binary inventory has no source identity.');
  const inventories = await Promise.all(
    ['debian-base.tsv', 'debian-runtime.tsv'].map((file) =>
      readFile(join(folder, file), 'utf8'),
    ),
  );
  /** @type {Set<string>} */
  const packages = new Set();
  for (const inventory of inventories) {
    for (const line of inventory.trim().split('\n')) {
      const [, , name, version] = line.split('\t');
      if (!name || !version)
        throw new Error('A Debian source entry is missing.');
      packages.add(
        `${snapshot}${encodeURIComponent(name)}/${encodeURIComponent(version)}/`,
      );
    }
  }
  await writeFile(
    join(folder, 'debian-sources.txt'),
    [...packages].sort((a, b) => a.localeCompare(b, 'en')).join('\n') + '\n',
  );
  await writeFile(
    join(folder, 'SOURCE.txt'),
    [
      'Tidy Notebook source and build inputs (AGPL-3.0-only)',
      commit
        ? `${repository}/tree/${commit}`
        : `Local build source repository: ${repository}`,
      `Debian source packages: ${snapshot}`,
      'See debian-sources.txt for exact versions, including the original base layers.',
      `Node.js: https://nodejs.org/dist/${process.version}/node-${process.version}.tar.xz`,
      `Sharp: https://github.com/lovell/sharp/tree/${sharpSourceCommit}`,
      `libvips: https://github.com/libvips/libvips/tree/v${vips}`,
      `libvips build scripts, dependency sources and patches: https://github.com/lovell/sharp-libvips/tree/${libvipsSourceCommit}`,
      'Use dpkg-source -x to unpack the source and recipes from a Debian source descriptor.',
      'Sharp and libvips are one WebAssembly module, and npm/wasm32 of the Sharp source builds it.',
      'You may replace it with a module that has a compatible modified library and debug your changes.',
      "In /app/server run node -p \"require('node:module').createRequire(require.resolve('sharp')).resolve('@img/sharp-wasm32/sharp.node')\". The module is the .wasm file in the lib folder beside that path.",
      'Bind mount the replacement at the path of the module or copy it there in a derived image. Keep the file name.',
      'Debian notices are in /usr/share/doc. Node notices are in /usr/local/LICENSE.',
      '',
    ].join('\n'),
  );
}

if (import.meta.main) {
  const [folder, commit] = process.argv.slice(2);
  if (!folder) throw new Error('Give the image notices folder.');
  await writeImageSources(folder, commit);
}
