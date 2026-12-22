import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';
import mcp from '../../integrations/tidy-notebook/mcp.json' with { type: 'json' };
import plugin from '../../integrations/tidy-notebook/plugin.json' with { type: 'json' };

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
  author: { name: listing.displayName, url: plugin.homepage },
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

// The Claude directory reads committed files from the plugin folder.
const [mode, destination, endpoint] = process.argv.slice(2);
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
  for (const icon of [
    listing.logo,
    listing.composerIcon,
    listing.logoDark,
    listing.composerIconDark,
  ]) {
    await readFile(join(source, icon));
  }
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
  throw new Error('Use --check, --write, or --local <new folder> <MCP URL>.');
}
