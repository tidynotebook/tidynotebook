/** Select the reviewed Linux glibc distribution records. */
import { basename } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { readJson, record } from './workspace.mjs';

/** @param {string} [architecture] */
export function distributionArchitecture(architecture = process.arch) {
  if (!['x64', 'arm64'].includes(architecture) || process.platform !== 'linux')
    throw new Error(
      `Unsupported distribution target: ${process.platform}/${architecture}.`,
    );
  return architecture;
}

/** @param {string} file @param {string} [architecture] */
export async function distributionManifest(file, architecture) {
  const manifest = await readJson(file);
  if (
    ![
      'base-packages.json',
      'base-sources.json',
      'runner-sources.json',
    ].includes(basename(file))
  )
    return manifest;
  const arch = distributionArchitecture(architecture);
  if (arch === 'arm64') {
    for (const key of ['packages', 'binaries']) {
      const rows = manifest[key];
      if (Array.isArray(rows))
        manifest[key] = rows.map((value) => {
          const row = record(value);
          if (typeof row.name === 'string')
            row.name = row.name.replace(/:amd64$/, ':arm64');
          return row;
        });
    }
  }
  return manifest;
}

if (import.meta.main) {
  const [file, output] = process.argv.slice(2);
  if (!file || !output) throw new Error('Give the manifest and output file.');
  await writeFile(
    output,
    JSON.stringify(await distributionManifest(file), null, 2) + '\n',
  );
}
