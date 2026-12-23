import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';
import mcp from '../../integrations/tidy-notebook/mcp.json' with { type: 'json' };
import plugin from '../../integrations/tidy-notebook/plugin.json' with { type: 'json' };
import { checkPluginArchive, writeArchive } from './plugin-archive.mjs';

const source = fileURLToPath(
  new URL('../../integrations/tidy-notebook/', import.meta.url),
);
/** @param {unknown} value */
const jsonText = (value) => JSON.stringify(value, null, 2) + '\n';
const listing = plugin.extensions['com.openai'].interface;
const server = Object.entries(mcp.mcpServers).find(
  ([name]) => name === plugin.name,
)?.[1];
if (server === undefined) {
  throw new Error('The MCP server name must match the plugin name.');
}
const documentationUrl = 'https://docs.tidynotebook.com/mcp/';

const claude = {
  name: plugin.name,
  displayName: listing.displayName,
  version: plugin.version,
  description: plugin.description,
  author: plugin.author,
  homepage: plugin.homepage,
  repository: plugin.repository,
  license: plugin.license,
  keywords: plugin.keywords,
  icon: listing.logo,
  documentationUrl,
  supportUrl: listing.supportURL,
  privacyPolicyUrl: listing.privacyPolicyURL,
  termsOfServiceUrl: listing.termsOfServiceURL,
};

/** @param {string} url */
function claudeMcp(url) {
  return { mcpServers: { [plugin.name]: { type: 'http', url } } };
}

const readme = `# ${listing.displayName}

${listing.longDescription}

[Guide](${documentationUrl}) | [Support](${listing.supportURL}) | [Privacy](${listing.privacyPolicyURL}) | [Terms](${listing.termsOfServiceURL})
`;
const files = {
  '.claude-plugin/plugin.json': await format(jsonText(claude), {
    parser: 'json',
  }),
  '.mcp.json': jsonText(claudeMcp(server.url)),
  'README.md': readme,
};

const icons = [
  listing.logo,
  listing.composerIcon,
  listing.logoDark,
  listing.composerIconDark,
];

/**
 * The OpenAI package in the Codex format: one folder with the manifest in
 * `.codex-plugin/`. It holds no portable `plugin.json`, because OpenAI ignores
 * the settings of the Codex manifest when both are present.
 */
const openaiArchive = async () => {
  const { interface: _listing, ...submission } =
    plugin.extensions['com.openai'];
  const manifest = {
    name: plugin.name,
    version: plugin.version,
    description: plugin.description,
    author: plugin.author,
    homepage: plugin.homepage,
    repository: plugin.repository,
    license: plugin.license,
    keywords: plugin.keywords,
    skills: './skills/',
    mcpServers: './.mcp.json',
    interface: listing,
    extensions: { 'com.openai': submission },
  };
  const connection = {
    mcpServers: {
      [plugin.name]: { url: server.url, extensions: server.extensions },
    },
  };
  const entries = await readdir(join(source, 'skills'), {
    recursive: true,
    withFileTypes: true,
  });
  const skills = entries.flatMap((entry) => {
    const path = join(entry.parentPath, entry.name);
    if (entry.isDirectory()) return [];
    if (!entry.isFile()) throw new Error(`${path} is not a regular file.`);
    return [relative(source, path).split(sep).join('/')];
  });
  const contents = new Map([
    ['.codex-plugin/plugin.json', Buffer.from(jsonText(manifest))],
    ['.mcp.json', Buffer.from(jsonText(connection))],
  ]);
  for (const path of [...icons.map((icon) => icon.slice(2)), ...skills])
    contents.set(path, await readFile(join(source, path)));
  const archive = writeArchive(
    new Map(
      [...contents].map(([path, content]) => [
        `${plugin.name}/${path}`,
        content,
      ]),
    ),
  );
  checkPluginArchive(archive);
  return archive;
};

const [mode, destination, endpoint] = process.argv.slice(2);
// The Claude directory reads committed files from the plugin folder.
if (mode === '--write') {
  await mkdir(join(source, '.claude-plugin'), { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(source, path), content);
  }
} else if (mode === '--check') {
  for (const [path, content] of Object.entries(files)) {
    if ((await readFile(join(source, path), 'utf8')) !== content) {
      throw new Error(
        `${path} differs from the shared package. Run node tools/release/connector-package.mjs --write.`,
      );
    }
  }
  for (const icon of icons) {
    await readFile(join(source, icon));
  }
} else if (mode === '--openai' && destination) {
  const archive = await openaiArchive();
  const output = resolve(destination);
  await writeFile(output, archive);
  const digest = createHash('sha256').update(archive).digest('hex');
  process.stdout.write(`${digest}  ${output}\n`);
} else if (mode === '--local' && destination && endpoint) {
  const url = new URL(endpoint);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Use a full HTTPS MCP URL with no credentials, query or fragment. HTTP is allowed on loopback.',
    );
  }
  const output = resolve(destination);
  await mkdir(output);
  await cp(source, output, { recursive: true });
  const localMcp = {
    $schema: mcp.$schema,
    mcpServers: { [plugin.name]: { type: server.type, url: url.href } },
  };
  await writeFile(join(output, 'mcp.json'), jsonText(localMcp));
  await writeFile(join(output, '.mcp.json'), jsonText(claudeMcp(url.href)));
} else {
  throw new Error(
    'Use --check, --write, --openai <file.zip>, or --local <new folder> <MCP URL>.',
  );
}
