/**
 * Holds the version policy over the manifests and the catalog.
 *
 * A manifest states an exact version, or it states `catalog:` and the catalog
 * of `pnpm-workspace.yaml` states that version once. This check resolves the
 * reference and then applies the same exact version rule to the resolved
 * value, so a range fails wherever a person writes it.
 */
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import {
  dirname,
  join,
  matchesGlob,
  posix,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  readJson,
  record,
  runCheck,
  trackedFiles,
  workspaces,
} from '../workspace.mjs';

/** A manifest states this, or the catalog states it for the manifest. */
const exact = /^\d+\.\d+\.\d+$/;
/** The catalog that `catalog:` with no name means. */
const defaultCatalog = 'default';

/**
 * Reads the catalogs of `pnpm-workspace.yaml`.
 *
 * The file is a flat map with two space steps, so this reads the two catalog
 * shapes directly and the tools keep their zero dependency rule. `catalog:`
 * becomes the `default` catalog, and each key under `catalogs:` becomes a
 * catalog of that name.
 *
 * @param {string} text
 * @returns {Record<string, Record<string, string>>}
 */
export function parseCatalogs(text) {
  /** @type {Record<string, Record<string, string>>} */
  const catalogs = {};
  /** @type {'none' | 'catalog' | 'catalogs'} */
  let section = 'none';
  let named = '';
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+#.*$/, '').trimEnd();
    const body = line.trimStart();
    if (body === '' || body.startsWith('#') || body.startsWith('-')) continue;
    const entry = /^(?:'([^']*)'|"([^"]*)"|([^:]+)):(.*)$/.exec(body);
    if (!entry) continue;
    const key = entry[1] ?? entry[2] ?? (entry[3] ?? '').trim();
    const value = (entry[4] ?? '').trim().replace(/^['"]|['"]$/g, '');
    const indent = line.length - body.length;
    if (indent === 0) {
      if (value !== '') section = 'none';
      else if (key === 'catalog') section = 'catalog';
      else if (key === 'catalogs') section = 'catalogs';
      else section = 'none';
      if (section === 'catalog') catalogs[defaultCatalog] ??= {};
      named = '';
    } else if (section === 'catalog' && indent === 2) {
      (catalogs[defaultCatalog] ??= {})[key] = value;
    } else if (section === 'catalogs' && indent === 2 && value === '') {
      named = key;
      catalogs[named] ??= {};
    } else if (section === 'catalogs' && indent === 4 && named !== '') {
      (catalogs[named] ??= {})[key] = value;
    }
  }
  return catalogs;
}

/**
 * Reads the base images of a Dockerfile.
 *
 * A `FROM` line that names an earlier stage is not an image, so it is left
 * out. A `--platform` flag before the image is skipped.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function baseImages(text) {
  /** @type {Set<string>} */
  const stages = new Set();
  /** @type {string[]} */
  const images = [];
  for (const line of text.split('\n')) {
    const from = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?\s*$/i.exec(
      line,
    );
    if (!from) continue;
    const image = from[1] ?? '';
    if (!stages.has(image.toLowerCase())) images.push(image);
    if (from[2]) stages.add(from[2].toLowerCase());
  }
  return images;
}

/**
 * The failures of one Node image reference against the pinned runtime.
 *
 * The tag names the exact release of `.node-version`, and the digest pins the
 * bytes of that release. A floating tag such as `26-bookworm-slim` is refused,
 * because the digest behind it moves to each new release of the line.
 *
 * @param {string} image
 * @param {string} runtime
 * @param {string} where
 * @returns {string[]}
 */
export function nodeImageFailures(image, runtime, where) {
  const reference = /^node:([^@\s]+)@sha256:[0-9a-f]{64}$/.exec(image);
  if (!reference)
    return [`${where} names ${image}; pin a node tag and its digest.`];
  const tag = reference[1] ?? '';
  if (tag !== runtime && !tag.startsWith(`${runtime}-`))
    return [
      `${where} runs node:${tag}; .node-version says ${runtime}. Move both in one commit.`,
    ];
  return [];
}

/**
 * The failures of the container images against the pinned runtime.
 *
 * The builder gives the runner its Node binary, so the image that production
 * runs and the release that the checks run are the same. The runner starts
 * from the Debian release of the Node image, because the binary links the
 * libraries of that release.
 *
 * @param {string} dockerfile
 * @param {string} runtime
 * @returns {string[]}
 */
export function imageFailures(dockerfile, runtime) {
  const images = [...new Set(baseImages(dockerfile))];
  const debian = images.filter((image) => image.startsWith('debian:'));
  const node = images.filter((image) => !image.startsWith('debian:'));
  if (node.length === 0) return ['Dockerfile names no Node image.'];
  const failures = node.flatMap((image) =>
    nodeImageFailures(image, runtime, 'Dockerfile'),
  );
  if (node.length > 1)
    failures.push('The stages of Dockerfile name different Node images.');
  if (debian.length > 1)
    failures.push('The stages of Dockerfile name different Debian images.');
  for (const image of debian) {
    const tag = /^debian:([^@\s]+)@sha256:[0-9a-f]{64}$/.exec(image)?.[1];
    if (tag === undefined)
      failures.push(
        `Dockerfile names ${image}; pin a debian tag and its digest.`,
      );
    else if (!node.every((one) => one.includes(`-${tag}@`)))
      failures.push(
        `Dockerfile runs on debian:${tag}; use the Debian release of the Node image.`,
      );
  }
  return failures;
}

/**
 * Resolves what a manifest declares to the version that the install uses.
 *
 * A plain specifier resolves to itself. A `catalog:` specifier resolves to the
 * catalog value, and a reference with no entry behind it is a failure, not a
 * pass.
 *
 * @param {string} name
 * @param {string} specifier
 * @param {Record<string, Record<string, string>>} catalogs
 * @returns {{ version: string; error: string }}
 */
export function resolveVersion(name, specifier, catalogs) {
  if (!specifier.startsWith('catalog:'))
    return { version: specifier, error: '' };
  const wanted = specifier.slice('catalog:'.length).trim() || defaultCatalog;
  const catalog = catalogs[wanted];
  if (!catalog)
    return {
      version: '',
      error: `${name} reads the catalog ${wanted}, which pnpm-workspace.yaml does not hold.`,
    };
  const version = catalog[name];
  if (typeof version !== 'string' || version === '')
    return {
      version: '',
      error: `${name} reads the catalog ${wanted}, which has no entry for it.`,
    };
  return { version, error: '' };
}

/**
 * Reads the patch files that `patchedDependencies` of `pnpm-workspace.yaml`
 * names.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function patchFiles(text) {
  /** @type {string[]} */
  const files = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (/^\S/.test(line)) inside = /^patchedDependencies:\s*$/.test(line);
    else if (inside) {
      const entry = /^\s+\S.*?:\s+['"]?([^'"\s]+)['"]?\s*$/.exec(line);
      if (entry?.[1]) files.push(entry[1]);
    }
  }
  return files;
}

/**
 * The failures of the install step of a Dockerfile against the files that
 * the install reads.
 *
 * `pnpm install --frozen-lockfile` reads each patch file and each workspace
 * manifest, so a `COPY` line before the first install must bring the file or
 * a folder that holds it. Without a patch the image build fails only after a
 * tag is pushed. Without a manifest pnpm still installs that project from the
 * lockfile, but it cannot compare the manifest with the lockfile, so a
 * manifest that drifted from the lockfile still builds an image.
 *
 * @param {string} dockerfile
 * @param {string[]} files
 * @returns {string[]}
 */
export function installCopyFailures(dockerfile, files) {
  const [sources = []] = copiedBefore(dockerfile, 'install');
  return files
    .filter((file) => !copiesFile(sources, file))
    .map(
      (file) =>
        `Dockerfile installs before it copies ${file}; copy it before pnpm install.`,
    );
}

/**
 * The instructions of a Dockerfile, each as one text. An instruction can go
 * over more than one line, with a backslash or as a heredoc.
 *
 * @param {string} dockerfile
 */
function instructionsOf(dockerfile) {
  /** @type {string[]} */
  const instructions = [];
  /** @type {string[]} */
  const heredocs = [];
  let text = '';
  for (const line of dockerfile.split('\n')) {
    if (heredocs.length > 0) {
      if (line.trim() === heredocs[0]) heredocs.shift();
      else if (!/^\s*#/.test(line)) text += `\n${line}`;
    } else {
      if (/^\s*(?:#|$)/.test(line)) continue;
      text += line.replace(/\\\s*$/, ' ');
      if (/\\\s*$/.test(line)) continue;
      if (/^\s*(?:RUN|COPY)\s/i.test(text))
        for (const [, , end = ''] of text.matchAll(
          /(?<=\s)\d*<<-?(["']?)([A-Za-z_]\w*)\1/g,
        ))
          heredocs.push(end);
    }
    if (heredocs.length > 0) continue;
    instructions.push(text.trim());
    text = '';
  }
  return instructions;
}

const pnpmOptions = '(?:\\s+(?:(?:--filter|-F|--dir|-C)\\s+\\S+|-\\S+))*';

/**
 * The files and folders that the stage holds before each `RUN` step that runs
 * a pnpm command, one list for each step.
 *
 * @param {string} dockerfile
 * @param {'install' | 'build'} command
 */
function copiedBefore(dockerfile, command) {
  const runs = new RegExp(
    `\\bpnpm${pnpmOptions}(?:\\s+run${pnpmOptions})?\\s+${command}(?![\\w:-])`,
  );
  /** @type {string[][]} */
  const steps = [];
  /** @type {Map<string, string[]>} */
  const stages = new Map();
  /** @type {string[]} */
  let sources = [];
  for (const instruction of instructionsOf(dockerfile)) {
    const from = /^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(
      instruction,
    );
    if (from) {
      sources = [...(stages.get(from[1]?.toLowerCase() ?? '') ?? [])];
      if (from[2]) stages.set(from[2].toLowerCase(), sources);
    }
    sources.push(...copySources(instruction));
    // The exec form is a JSON list of the words.
    if (
      /^RUN\s/i.test(instruction) &&
      runs.test(instruction.replaceAll(/["',[\]]+/g, ' '))
    )
      steps.push([...sources]);
  }
  return steps;
}

/** @param {string} instruction */
function copySources(instruction) {
  const copy = /^COPY\s+((?:--\S+\s+)*)(.+)$/i.exec(instruction);
  if (!copy || copy[1]?.includes('--from=')) return [];
  return (copy[2] ?? '')
    .trim()
    .split(/\s+/)
    .slice(0, -1)
    .map((word) => word.replace(/^\.\//, '').replace(/\/$/, ''));
}

/** @param {string[]} sources @param {string} file */
function copiesFile(sources, file) {
  return sources.some(
    (source) =>
      source === '.' || file === source || file.startsWith(`${source}/`),
  );
}

/**
 * Tells whether `.dockerignore` keeps a file out of the image build context.
 *
 * A rule matches the file or a folder above it, the last matching rule wins,
 * and a rule that starts with `!` brings the file back, as Docker reads them.
 *
 * @param {string} ignore
 * @param {string} file
 * @returns {boolean}
 */
export function outsideContext(ignore, file) {
  const parts = file.split('/');
  const paths = parts.map((_, index) => parts.slice(0, index + 1).join('/'));
  let excluded = false;
  for (const raw of ignore.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const keep = line.startsWith('!');
    const rule = (keep ? line.slice(1) : line)
      .replace(/^\.?\//, '')
      .replace(/\/$/, '');
    if (paths.some((path) => matchesGlob(path, rule))) excluded = !keep;
  }
  return excluded;
}

/**
 * The failures of the dependency folders that the image build context keeps.
 *
 * A local install writes `node_modules` in the root and in each workspace
 * member. Docker reads a bare `node_modules` rule for the root folder only, so
 * a plain build from a checkout copies the links of each member into the
 * image. Every one of those folders must stay out of the context.
 *
 * @param {string} ignore
 * @param {string[]} members The relative directories of the workspace members.
 * @returns {string[]}
 */
export function dependencyFolderFailures(ignore, members) {
  return ['', ...members]
    .map((member) =>
      member === '' ? 'node_modules' : `${member}/node_modules`,
    )
    .filter((folder) => !outsideContext(ignore, `${folder}/a`))
    .map(
      (folder) =>
        `.dockerignore keeps ${folder} in the image build; ignore **/node_modules.`,
    );
}

const typescriptSources = new Map([
  ['.js', ['.ts', '.tsx', '.d.ts']],
  ['.mjs', ['.mts', '.d.mts']],
  ['.cjs', ['.cts', '.d.cts']],
]);

/** @param {string} target */
function importPaths(target) {
  const extension = posix.extname(target);
  const stem = target.slice(0, target.length - extension.length);
  return [
    ...(typescriptSources.get(extension) ?? []).map((type) => stem + type),
    target,
  ];
}

/**
 * The failures of the files that the image build type-checks against the
 * build context.
 *
 * `pnpm build` runs the root `tsc` inside the image, so each file that the
 * root and workspace build configs include must import files that Docker
 * copies into the builder before compilation.
 *
 * @param {string} dockerfile
 * @param {string} ignore
 * @param {readonly string[]} files Root files selected by TypeScript.
 * @param {ReadonlySet<string>} context
 * @param {(path: string) => Promise<string>} readSource
 * @returns {Promise<string[]>}
 */
export async function contextImportFailures(
  dockerfile,
  ignore,
  files,
  context,
  readSource,
) {
  const steps = copiedBefore(dockerfile, 'build');
  if (steps.length === 0)
    return [
      'Dockerfile has no RUN step with pnpm build that this check can read, so it cannot compare the imports with the build context.',
    ];
  /** @type {Set<string>} */
  const failures = new Set();
  for (const sources of steps)
    for (const failure of await stepImportFailures(
      sources,
      ignore,
      files,
      context,
      readSource,
    ))
      failures.add(failure);
  return [...failures];
}

/**
 * The failures of one build step, which has only the files of `sources`.
 *
 * @param {string[]} sources
 * @param {string} ignore
 * @param {readonly string[]} files
 * @param {ReadonlySet<string>} context
 * @param {(path: string) => Promise<string>} readSource
 */
async function stepImportFailures(sources, ignore, files, context, readSource) {
  const { parseSync } = await import('oxc-parser');
  /** @type {string[]} */
  const failures = [];
  const pending = [...files];
  const visited = new Set();
  for (const file of pending) {
    if (visited.has(file)) continue;
    visited.add(file);
    if (
      !/\.(?:[cm]?[jt]s|[jt]sx)$/.test(file) ||
      !context.has(file) ||
      !copiesFile(sources, file)
    )
      continue;
    const text = await readSource(file);
    const { module } = parseSync(file, text);
    const imports = [
      ...module.staticImports.map((entry) => entry.moduleRequest.value),
      ...module.staticExports.flatMap(({ entries }) =>
        entries.flatMap(({ moduleRequest }) => moduleRequest?.value ?? []),
      ),
      ...module.dynamicImports.flatMap(({ moduleRequest }) => {
        const expression = text.slice(moduleRequest.start, moduleRequest.end);
        return /^(['"])([^'"]+)\1$/.exec(expression)?.[2] ?? [];
      }),
    ];
    for (const specifier of imports) {
      if (!/^\.{1,2}\//.test(specifier)) continue;
      const target = posix.join(
        posix.dirname(file),
        specifier.replace(/[?#].*$/, ''),
      );
      const imported = importPaths(target).find(
        (path) => context.has(path) && copiesFile(sources, path),
      );
      if (imported !== undefined) {
        pending.push(imported);
        continue;
      }
      if (outsideContext(ignore, target))
        failures.push(
          `${file} imports ${target}, which .dockerignore keeps out of the image build.`,
        );
      else if (!copiesFile(sources, target))
        failures.push(
          `${file} imports ${target}, which Dockerfile does not copy before pnpm build.`,
        );
      else
        failures.push(
          `${file} imports ${target}, which is missing from the Docker build context.`,
        );
    }
  }
  return failures;
}

/**
 * The root files selected by the installed compiler for each build.
 *
 * @param {string} directory
 * @param {readonly { path: string; manifest: Record<string, unknown> }[]} members
 * @param {ReadonlySet<string>} context
 * @param {string} dockerfile
 */
function typeCheckedFiles(directory, members, context, dockerfile) {
  const steps = copiedBefore(dockerfile, 'build');
  const compiler = join(
    dirname(fileURLToPath(import.meta.resolve('typescript/package.json'))),
    'bin/tsc',
  );
  const projects = [
    directory,
    ...members
      .filter((item) => typeof record(item.manifest.scripts).build === 'string')
      .map((item) => item.path),
  ];
  /** @type {string[]} */
  const files = [];
  for (const project of projects) {
    const folder = relative(directory, project).split(sep).join('/');
    const names =
      project === directory
        ? ['tsconfig.json']
        : ['tsconfig.build.json', 'tsconfig.json'];
    const config = names
      .map((name) => posix.join(folder, name))
      .find(
        (path) =>
          context.has(path) &&
          steps.some((sources) => copiesFile(sources, path)),
      );
    if (config === undefined) continue;
    const output = execFileSync(
      process.execPath,
      [compiler, '--showConfig', '-p', join(directory, config)],
      {
        cwd: project,
        encoding: 'utf8',
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    const selected = record(JSON.parse(output)).files;
    if (Array.isArray(selected))
      files.push(...selected.map((path) => posix.join(folder, String(path))));
  }
  return files;
}

/**
 * @typedef {object} VersionRules
 * @property {string} scope The scope of every workspace package.
 * @property {string} typescript The version of TypeScript.
 * @property {{ name: string; typescript: string }} [generator] The package that
 *   generates code with the compiler API of an older TypeScript.
 * @property {{ scope: string; folder: string }} [linked] The packages that a
 *   manifest links from a folder of the repository.
 */

/**
 * The version policy over one workspace tree, and the manifests it read.
 *
 * @param {string} directory
 * @param {VersionRules} rules
 * @returns {Promise<{ failures: string[]; count: number }>}
 */
export async function versionPolicy(directory, rules) {
  const { generator } = rules;
  const manifest = await readJson(join(directory, 'package.json'));
  const workspaceText = await readFile(
    join(directory, 'pnpm-workspace.yaml'),
    'utf8',
  ).catch(() => '');
  const catalogs = parseCatalogs(workspaceText);
  const runtime = (
    await readFile(join(directory, '.node-version'), 'utf8').catch(() => '')
  ).trim();
  /** @type {string[]} */
  const failures = [];
  if (
    !/^pnpm@\d+\.\d+\.\d+(?:\+sha512\.[a-f0-9]{128})?$/.test(
      String(manifest.packageManager),
    )
  )
    failures.push('Pin a stable pnpm version.');
  // One pinned runtime and one pinned package manager, recorded in both places.
  const engines = record(manifest.engines);
  if (engines.node !== runtime)
    failures.push(
      `engines.node is ${String(engines.node)}; .node-version says ${runtime}.`,
    );
  // The container runs the release that every check runs.
  const dockerfile = await readFile(
    join(directory, 'Dockerfile'),
    'utf8',
  ).catch(() => '');
  failures.push(...imageFailures(dockerfile, runtime));
  const ignore = await readFile(join(directory, '.dockerignore'), 'utf8').catch(
    () => '',
  );
  const members = await workspaces(directory);
  const manifests = [
    'package.json',
    ...members.map(
      (item) =>
        `${relative(directory, item.path).split(sep).join('/')}/package.json`,
    ),
  ].filter((file) => !outsideContext(ignore, file));
  failures.push(
    ...installCopyFailures(dockerfile, [
      ...patchFiles(workspaceText),
      ...manifests,
    ]),
  );
  failures.push(
    ...dependencyFolderFailures(
      ignore,
      members.map((item) =>
        relative(directory, item.path).split(sep).join('/'),
      ),
    ),
  );
  const context = new Set(
    trackedFiles(directory).filter((path) => !outsideContext(ignore, path)),
  );
  failures.push(
    ...(await contextImportFailures(
      dockerfile,
      ignore,
      typeCheckedFiles(directory, members, context, dockerfile),
      context,
      (path) => readFile(join(directory, path), 'utf8'),
    )),
  );
  const pinnedManager = String(manifest.packageManager).split('+')[0] ?? '';
  const expectedManager = pinnedManager.replace(/^pnpm@/, '');
  if (engines.pnpm !== expectedManager)
    failures.push(
      `engines.pnpm is ${String(engines.pnpm)}; packageManager says ${expectedManager}.`,
    );
  const packages = [{ path: directory, manifest }, ...members];
  for (const item of packages) {
    for (const group of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
    ]) {
      for (const [name, declared] of Object.entries(
        record(item.manifest[group]),
      )) {
        const specifier = String(declared);
        if (name.startsWith(rules.scope)) {
          if (specifier !== 'workspace:*')
            failures.push(
              `${item.path}: ${name} needs an exact stable version (workspace:*).`,
            );
          continue;
        }
        if (rules.linked && name.startsWith(rules.linked.scope)) {
          const folder = resolve(
            directory,
            rules.linked.folder,
            name.slice(rules.linked.scope.length),
          );
          const wanted = `link:${relative(item.path, folder).split(sep).join('/')}`;
          if (specifier !== wanted)
            failures.push(`${item.path}: ${name} must be ${wanted}.`);
          continue;
        }
        const resolved = resolveVersion(name, specifier, catalogs);
        if (resolved.error !== '') {
          failures.push(`${item.path}: ${resolved.error}`);
          continue;
        }
        if (!exact.test(resolved.version))
          failures.push(`${item.path}: ${name} needs an exact stable version.`);
        if (name === 'typescript') {
          const expected =
            generator !== undefined && item.manifest.name === generator.name
              ? generator.typescript
              : rules.typescript;
          if (resolved.version !== expected)
            failures.push(`${item.path}: TypeScript must be ${expected}.`);
        }
      }
    }
    if (generator !== undefined && item.manifest.name === generator.name) {
      const declared = String(record(item.manifest.devDependencies).typescript);
      if (
        resolveVersion('typescript', declared, catalogs).version !==
        generator.typescript
      )
        failures.push(
          `${generator.name} must own TypeScript ${generator.typescript}.`,
        );
    }
  }
  return { failures, count: packages.length };
}

/**
 * Runs the policy, and adds the checks that read the running process.
 *
 * A fixture tree has no running process behind it, so those two checks run
 * over the repository only.
 *
 * @param {string} directory
 * @param {boolean} isRepository
 * @param {VersionRules} rules
 * @returns {Promise<number>}
 */
export async function checkVersions(directory, isRepository, rules) {
  const { failures, count } = await versionPolicy(directory, rules);
  if (isRepository) {
    const runtime = (
      await readFile(join(directory, '.node-version'), 'utf8')
    ).trim();
    if (process.versions.node !== runtime)
      failures.unshift(`Use Node ${runtime}; found ${process.versions.node}.`);
    const manager = process.env.npm_config_user_agent;
    const pinned =
      String(
        (await readJson(join(directory, 'package.json'))).packageManager,
      ).split('+')[0] ?? '';
    if (manager && !manager.startsWith(pinned.replace('@', '/') + ' '))
      failures.push(
        'The running package manager does not match packageManager.',
      );
  }
  if (failures.length) {
    process.stderr.write(`${failures.join('\n')}\n`);
    return 1;
  }
  process.stdout.write(`Version policy passed for ${count} manifest(s).\n`);
  return 0;
}

/** @satisfies {VersionRules} */
export const versionRules = {
  scope: '@tidynotebook/',
  typescript: '7.0.2',
  generator: { name: '@tidynotebook/sdk-codegen', typescript: '6.0.3' },
};

// The helpers above stay importable, so the check itself runs only when this
// file is the program.
if (import.meta.main)
  await runCheck((directory, isRepository) =>
    checkVersions(directory, isRepository, versionRules),
  );
