import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'prettier';
import openaiConnection from '../../integrations/openai-connection.json' with { type: 'json' };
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

/** The check of the Claude directory asks for the icon at this path. */
const claudeIcon = '.claude-plugin/icon.png';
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
  icon: `./${claudeIcon}`,
  documentationUrl,
  supportUrl: listing.supportURL,
  privacyPolicyUrl: listing.privacyPolicyURL,
  termsOfServiceUrl: listing.termsOfServiceURL,
};

/** @param {string} url */
function claudeMcp(url) {
  return { mcpServers: { [plugin.name]: { type: 'http', url } } };
}

/** Antigravity shows one logo on its light theme and on its dark theme. */
const antigravityLogo = 'assets/notebook-tile.png';
const antigravity = {
  $schema: 'https://antigravity.google/schemas/v1/plugin.json',
  name: plugin.name,
  displayName: listing.displayName,
  version: plugin.version,
  description: plugin.description,
  logo: antigravityLogo,
  suggestedPrompts: listing.defaultPrompt,
  author: plugin.author,
  homepage: documentationUrl,
  repository: plugin.repository,
  license: plugin.license,
  keywords: plugin.keywords,
};

/** @param {string} url */
function antigravityMcp(url) {
  return { mcpServers: { [plugin.name]: { url } } };
}

const links = `[Guide](${documentationUrl}) | [Support](${listing.supportURL}) | [Privacy](${listing.privacyPolicyURL}) | [Terms](${listing.termsOfServiceURL})`;

const antigravityReadme = `# ${listing.displayName}

Work with your ${listing.displayName} notes and tasks in Antigravity.

## What you can do

- Search and read notes, and compare them with earlier versions.
- Create notes, add text to a section and change the text of a note.
- Find tasks, add them with dates and reminders, and complete them.
- See what changed in a workspace.

A note or a task that the agent deletes goes to Trash. You can restore it.

## Set up

1. Add the plugin. You need a ${listing.displayName} account. You do not need an API key.
2. Open the plugin and select **Sign in**. Your browser opens.
3. Choose the access to notes and to tasks: no access, read, or read and write.

To remove the access, open **Settings** in ${listing.displayName}, then **API keys and apps**.

## Examples

${listing.defaultPrompt.map((prompt) => `- "${prompt}"`).join('\n')}

${links}
`;

const hostedUsageEvents = `The hosted service records usage events. The event of a tool call has the name of the tool and its result: \`ok\`, \`refused\` or \`failed\`. An event can also say that a note or a task was made or changed through a connected app. An event has no text and no title. For a new task, it also says if the task has a due date and an assignee. A code replaces your account. To stop the events, turn off **Send usage analytics** in **Settings**, **Profile**.`;

/**
 * @param {string} url
 * @param {string} usageEvents
 */
const readme = (url, usageEvents) => `# ${listing.displayName}

${listing.longDescription}

## Examples

${listing.defaultPrompt.map((prompt) => `- "${prompt}"`).join('\n')}

## What the plugin runs and sends

- It has one skill, as plain text, and one connection to the ${listing.displayName} server at ${url}.
- It runs no program on your computer and downloads none.
- Each tool call sends its input to this server, for example a search text or the text of a note. The server uses only the access that you allow at the sign-in.
- ${usageEvents}
- ${listing.displayName} can send the reminder of a task to the channels that you set up in the app, for example Slack or Discord.

${links}
`;
const files = {
  '.claude-plugin/plugin.json': await format(jsonText(claude), {
    parser: 'json',
  }),
  '.mcp.json': jsonText(claudeMcp(server.url)),
  '.antigravity-plugin/plugin.json': await format(jsonText(antigravity), {
    parser: 'json',
  }),
  '.antigravity-plugin/README.md': antigravityReadme,
  'mcp_config.json': jsonText(antigravityMcp(server.url)),
  'README.md': readme(server.url, hostedUsageEvents),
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
      [plugin.name]: { url: server.url, extensions: openaiConnection },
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
// The directories of Claude and Antigravity read committed files from the
// plugin folder.
if (mode === '--write') {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(source, path)), { recursive: true });
    await writeFile(join(source, path), content);
  }
  await cp(join(source, listing.logo), join(source, claudeIcon));
} else if (mode === '--check') {
  for (const [path, content] of Object.entries(files)) {
    if ((await readFile(join(source, path), 'utf8')) !== content) {
      throw new Error(
        `${path} differs from the shared package. Run node tools/release/connector-package.mjs --write.`,
      );
    }
  }
  for (const icon of [...icons, antigravityLogo]) {
    await readFile(join(source, icon));
  }
  const logo = await readFile(join(source, listing.logo));
  if (!logo.equals(await readFile(join(source, claudeIcon)))) {
    throw new Error(
      `${claudeIcon} differs from ${listing.logo}. Run node tools/release/connector-package.mjs --write.`,
    );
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
  await writeFile(
    join(output, 'mcp_config.json'),
    jsonText(antigravityMcp(url.href)),
  );
  await writeFile(
    join(output, 'README.md'),
    readme(
      url.href,
      'The person who runs this server decides if it records usage events.',
    ),
  );
} else {
  throw new Error(
    'Use --check, --write, --openai <file.zip>, or --local <new folder> <MCP URL>.',
  );
}
