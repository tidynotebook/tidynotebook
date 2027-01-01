import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkPluginArchive, writeArchive } from './plugin-archive.mjs';
import antigravity from '../../integrations/tidy-notebook/.antigravity-plugin/plugin.json' with { type: 'json' };
import openaiConnection from '../../integrations/openai-connection.json' with { type: 'json' };
import claude from '../../integrations/claude/tidy-notebook/.claude-plugin/plugin.json' with { type: 'json' };
import mcp from '../../integrations/tidy-notebook/mcp.json' with { type: 'json' };
import plugin from '../../integrations/tidy-notebook/plugin.json' with { type: 'json' };

const source = new URL('../../integrations/tidy-notebook/', import.meta.url);
const claudeFolder = new URL(
  '../../integrations/claude/tidy-notebook/',
  import.meta.url,
);
const script = fileURLToPath(
  new URL('./connector-package.mjs', import.meta.url),
);

await test('the committed packages use the shared connector metadata', () => {
  execFileSync(process.execPath, [script, '--check']);
});

// The Claude directory refuses each image that is not the icon, and a text that
// names an image. It reads "pass" before a code word as the password program of
// that name.
await test('the package keeps the known rules of the Claude directory', async () => {
  const entries = await readdir(claudeFolder, {
    recursive: true,
    withFileTypes: true,
  });
  assert.deepEqual(
    entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) =>
        relative(
          fileURLToPath(claudeFolder),
          join(entry.parentPath, entry.name),
        ),
      )
      .sort(),
    [
      '.claude-plugin/icon.png',
      '.claude-plugin/plugin.json',
      '.mcp.json',
      'README.md',
      'skills/tidy-notebook/SKILL.md',
    ],
  );
  assert.equal(claude.icon, './.claude-plugin/icon.png');
  for (const path of ['README.md', 'skills/tidy-notebook/SKILL.md']) {
    const text = await readFile(new URL(path, claudeFolder), 'utf8');
    assert.doesNotMatch(text, /\.(?:png|jpe?g|gif|webp|svg|ico|woff2?)\b/iu);
    assert.doesNotMatch(text, /\bpass\b[^`.]*`/iu);
  }
});

await test('the support link opens a page of the guide', async () => {
  const { supportURL } = plugin.extensions['com.openai'].interface;
  const page = /^https:\/\/docs\.tidynotebook\.com\/([a-z-]+)\/$/.exec(
    supportURL,
  )?.[1];
  assert.ok(page, supportURL);
  await readFile(new URL(`../../docs/guide/${page}.md`, import.meta.url));
});

await test('the Antigravity package has the fields that its Marketplace requires', async () => {
  assert.match(antigravity.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.match(antigravity.version, /^\d+\.\d+\.\d+$/);
  assert.equal(antigravity.displayName, 'Tidy Notebook');
  assert.equal(antigravity.author.name, 'Tidy Notebook');
  assert.ok(antigravity.description !== '');
  assert.ok(antigravity.suggestedPrompts.length <= 3);

  const logo = await readFile(new URL(antigravity.logo, source));
  assert.equal(logo.toString('latin1', 1, 4), 'PNG');
  assert.deepEqual([logo.readUInt32BE(16), logo.readUInt32BE(20)], [512, 512]);
});

await test('a local copy points every client at the given server', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-plugin-'));
  const output = join(directory, 'copy');
  const url = 'https://notes.example.com/mcp';
  try {
    execFileSync(process.execPath, [script, '--local', output, url]);
    for (const [file, server] of Object.entries({
      'mcp.json': { type: 'streamable-http', url },
      '.mcp.json': { type: 'http', url },
      'mcp_config.json': { url },
    }))
      assert.partialDeepStrictEqual(
        JSON.parse(await readFile(join(output, file), 'utf8')),
        { mcpServers: { 'tidy-notebook': server } },
        file,
      );
    const readme = await readFile(join(output, 'README.md'), 'utf8');
    assert.ok(readme.includes(`server at ${url}.`));
    assert.doesNotMatch(readme, /mcp\.tidynotebook\.com|hosted service/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('the OpenAI package declares dynamic registration and the production OAuth endpoints', () => {
  const { auth } = openaiConnection['com.openai'];
  assert.equal(
    auth.authorizationUrl,
    'https://app.tidynotebook.com/api/auth/oauth2/authorize',
  );
  assert.equal(
    auth.tokenUrl,
    'https://app.tidynotebook.com/api/auth/oauth2/token',
  );
  assert.equal(
    auth.registrationUrl,
    'https://app.tidynotebook.com/api/auth/oauth2/register',
  );
  assert.deepEqual(auth.client, { mode: 'dcr' });
  assert.deepEqual(auth.baseScopes, ['notes:read', 'tasks:read']);
  assert.deepEqual(auth.defaultScopes, [
    'notes:write',
    'tasks:write',
    'offline_access',
  ]);
});

await test('the OpenAI ZIP holds one plugin folder in the Codex format', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-plugin-'));
  try {
    const [first, second] = ['first.zip', 'second.zip'].map((name) => {
      const output = join(directory, name);
      execFileSync(process.execPath, [script, '--openai', output]);
      return output;
    });
    assert.ok(first && second);
    const archive = await readFile(first);
    assert.deepEqual(archive, await readFile(second));

    const files = checkPluginArchive(archive);
    assert.deepEqual([...files.keys()].sort(), [
      '.codex-plugin/plugin.json',
      '.mcp.json',
      'assets/notebook-dark.png',
      'assets/notebook-light.png',
      'skills/tidy-notebook/SKILL.md',
    ]);
    for (const [path, content] of files)
      if (path.startsWith('assets/') || path.startsWith('skills/'))
        assert.deepEqual(
          content,
          await readFile(
            new URL(
              `../../integrations/tidy-notebook/${path}`,
              import.meta.url,
            ),
          ),
        );

    const { $schema: _schema, extensions, ...identity } = plugin;
    const { interface: listing, ...submission } = extensions['com.openai'];
    assert.deepEqual(
      JSON.parse(String(files.get('.codex-plugin/plugin.json'))),
      {
        ...identity,
        skills: './skills/',
        mcpServers: './.mcp.json',
        interface: listing,
        extensions: { 'com.openai': submission },
      },
    );
    const { url } = mcp.mcpServers['tidy-notebook'];
    assert.deepEqual(JSON.parse(String(files.get('.mcp.json'))), {
      mcpServers: { 'tidy-notebook': { url, extensions: openaiConnection } },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

await test('the listing keeps the limits of an OpenAI directory submission', () => {
  const { interface: listing, review } = plugin.extensions['com.openai'];
  assert.ok(plugin.author.name.length <= 120);
  assert.ok(listing.developerName !== '' && listing.developerName.length <= 80);
  assert.ok(listing.displayName.length <= 30);
  assert.ok(listing.shortDescription.length <= 30);
  assert.ok(listing.longDescription.length <= 4000);
  assert.ok(plugin.description.length <= 1024);
  assert.ok(listing.capabilities.length <= 20);
  assert.ok(listing.capabilities.every((entry) => entry.length <= 120));
  assert.ok(listing.defaultPrompt.length <= 3);
  assert.ok(listing.defaultPrompt.every((prompt) => prompt.length <= 128));
  assert.equal(review.test_cases.positive.length, 5);
  assert.equal(review.test_cases.negative.length, 3);
});

await test('the archive check refuses a package that OpenAI cannot read', () => {
  const icon = './assets/icon.png';
  const manifest = {
    name: 'demo',
    skills: './skills/',
    mcpServers: './.mcp.json',
    interface: {
      logo: icon,
      composerIcon: icon,
      logoDark: icon,
      composerIconDark: icon,
    },
  };
  /** @param {Record<string, unknown>} [change] */
  const files = (change = {}) => ({
    'demo/.codex-plugin/plugin.json': JSON.stringify({
      ...manifest,
      ...change,
    }),
    'demo/.mcp.json': '{}',
    'demo/assets/icon.png': 'icon',
    'demo/skills/demo/SKILL.md': 'skill',
  });
  /** @param {Record<string, string>} contents */
  const archive = (contents) =>
    writeArchive(
      new Map(
        Object.entries(contents).map(([path, text]) => [
          path,
          Buffer.from(text),
        ]),
      ),
    );
  checkPluginArchive(archive(files()));

  const { 'demo/.codex-plugin/plugin.json': _manifest, ...noManifest } =
    files();
  /** @type {[RegExp, Record<string, string>][]} */
  const refused = [
    [/not a plain relative path/, { ...files(), 'plugin.json': '{}' }],
    [/not a plain relative path/, { ...files(), 'demo/skills/../x': '' }],
    [/not a plain relative path/, { ...files(), '/demo/skills/x': '' }],
    [/exactly one plugin folder/, { ...files(), 'other/skills/x': '' }],
    [/does not belong/, { ...files(), 'demo/plugin.json': '{}' }],
    [/does not belong/, { ...files(), 'demo/.env': '' }],
    [/occurs twice/, { ...files(), 'demo/assets/ICON.png': '' }],
    [/no \.codex-plugin\/plugin\.json/, noManifest],
    [/plugin name are different/, files({ name: 'other' })],
    [
      /interface\.logo must name a file/,
      files({
        interface: { ...manifest.interface, logo: './assets/../icon.png' },
      }),
    ],
  ];
  for (const [message, contents] of refused)
    assert.throws(() => checkPluginArchive(archive(contents)), message);

  const link = archive(files());
  const directory = link.readUInt32LE(link.length - 6);
  link.writeUInt32LE((0o120777 << 16) >>> 0, directory + 38);
  assert.throws(() => checkPluginArchive(link), /is not a regular file/);

  const renamed = archive(files());
  renamed.write(
    'demo/../outside_.png',
    renamed.indexOf('demo/assets/icon.png'),
  );
  assert.throws(
    () => checkPluginArchive(renamed),
    /a different name in its local header/,
  );
});

await test('both local clients use the requested address and the same skill and icons', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-plugin-'));
  const output = join(directory, 'tidy-notebook');
  const url = 'http://127.0.0.1:40321/mcp';
  try {
    execFileSync(process.execPath, [script, '--local', output, url]);
    assert.deepEqual(
      JSON.parse(await readFile(join(output, '.mcp.json'), 'utf8')),
      {
        mcpServers: { 'tidy-notebook': { type: 'http', url } },
      },
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(output, 'mcp.json'), 'utf8')),
      {
        $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
        mcpServers: { 'tidy-notebook': { type: 'streamable-http', url } },
      },
    );
    for (const file of [
      'assets/notebook-light.png',
      'assets/notebook-dark.png',
      'skills/tidy-notebook/SKILL.md',
    ]) {
      assert.deepEqual(
        await readFile(join(output, file)),
        await readFile(
          new URL(`../../integrations/tidy-notebook/${file}`, import.meta.url),
        ),
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
