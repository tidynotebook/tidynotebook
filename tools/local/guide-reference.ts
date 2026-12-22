/**
 * The generated reference blocks of the guide.
 *
 * Each block sits between two markers in a guide page and is made from the
 * code that owns the facts, so the page cannot drift from the product. The
 * unit test holds each page to its block. `--write` rewrites the blocks.
 *
 * Usage: `node tools/local/guide-reference.ts --write`
 */
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createMcpTools } from '../../apps/server/src/mcp/registry.ts';
import { settingsPages } from '../../apps/web/src/lib/settings-routes.ts';

const root = join(import.meta.dirname, '../..');

/** One generated block of one guide page. */
export type GuideBlock = {
  readonly file: string;
  readonly name: string;
  readonly render: () => string;
};

function cell(text: string): string {
  return text.replace(/\s+/g, ' ').replaceAll('|', '\\|').trim();
}

function table(head: readonly string[], rows: readonly string[][]): string {
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
  ].join('\n');
}

/**
 * What each page of Settings holds, by its address. A new page fails the
 * guide test until it has a line here, so the guide names every page.
 */
export const settingsPageContents: Readonly<Record<string, string>> = {
  account:
    'Your name, email address, storage use, usage analytics choice and account deletion.',
  billing: 'Your plan, usage, payment method and invoices.',
  devices: 'Every signed-in browser. Sign out one or all others.',
  'api-keys-apps': 'API keys and connected AI apps.',
  general: 'What opens first, and your time zone.',
  appearance: 'Mode, theme, imported themes and spell check.',
  tasks: 'Tasks from all workspaces, and the automatic reminder.',
  notifications: 'Reminder channels, and task names on the lock screen.',
  offline: 'Whether this device keeps images and older versions.',
  members: 'Members, roles and invitations of the open workspace.',
  'daily-notes': 'Daily note template, folder and name format.',
  templates: 'The template folder of the open workspace.',
  'export-import': 'Export or import the open workspace as a zip file.',
  accounts: 'Who can sign up, invitations and accounts.',
  mail: 'The mail server of the installation.',
  legal: 'Terms and privacy notice of the installation.',
  reports: 'Reports of published links.',
};

/** Every page of Settings, in the order of its sidebar. */
export function settingsTable(): string {
  return table(
    ['Page', 'Group', 'What it holds'],
    settingsPages.map((page) => {
      const contents = settingsPageContents[page.path];
      if (contents === undefined)
        throw new Error(
          `Add the Settings page ${page.path} to settingsPageContents.`,
        );
      return [`**${page.title}**`, page.group, contents];
    }),
  );
}

function inputNames(schema: unknown): string[] {
  if (schema === null || typeof schema !== 'object') return [];
  const names = new Set<string>();
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    const properties: unknown = Reflect.get(node, 'properties');
    if (properties !== null && typeof properties === 'object')
      for (const name of Object.keys(properties)) names.add(name);
    for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
      const members: unknown = Reflect.get(node, keyword);
      if (Array.isArray(members)) members.forEach(visit);
    }
  };
  visit(schema);
  return [...names];
}

/** Every MCP tool, with its access, plan feature and inputs. */
export function mcpToolTable(): string {
  const tools = createMcpTools('https://pages.example.invalid');
  return table(
    ['Tool', 'Access', 'Inputs', 'What it does'],
    tools.map((tool) => {
      const access = [tool.scope, tool.alternativeReadScope]
        .filter((scope) => scope !== undefined)
        .map((scope) => `\`${scope}\``)
        .join(' or ');
      return [
        `\`${tool.definition.name}\``,
        tool.planFeature === undefined
          ? access
          : `${access}, plan feature \`${tool.planFeature}\``,
        inputNames(tool.definition.inputSchema)
          .map((name) => `\`${name}\``)
          .join(', '),
        tool.definition.description ?? '',
      ];
    }),
  );
}

export const guideBlocks: readonly GuideBlock[] = [
  { file: 'settings.md', name: 'settings-pages', render: settingsTable },
  { file: 'mcp-tools.md', name: 'mcp-tools', render: mcpToolTable },
];

export function guidePath(file: string): string {
  return join(root, 'docs/guide', file);
}

function markers(name: string): readonly [string, string] {
  return [`<!-- generated:${name}:start -->`, `<!-- generated:${name}:end -->`];
}

/** The text between the markers of one block, or `null` without markers. */
export function readBlock(text: string, name: string): string | null {
  const [start, end] = markers(name);
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  if (from === -1 || to < from) return null;
  return text.slice(from + start.length, to);
}

/** The page with the block between its markers replaced. */
export function writeBlock(text: string, name: string, block: string): string {
  const [start, end] = markers(name);
  const current = readBlock(text, name);
  if (current === null)
    throw new Error(`The page has no ${start} and ${end} markers.`);
  return text.replace(
    `${start}${current}${end}`,
    `${start}\n\n${block}\n\n${end}`,
  );
}

/** The cells of each table row, so Prettier column padding does not count. */
export function tableCells(text: string): string[][] {
  return text
    .trim()
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/)
        .slice(1, -1)
        .map((value) => value.trim().replace(/^-+$/, '---')),
    );
}

async function main(): Promise<void> {
  if (process.argv[2] !== '--write') {
    process.stderr.write(
      'Usage: node tools/local/guide-reference.ts --write\n',
    );
    process.exit(1);
  }
  const files: string[] = [];
  for (const block of guideBlocks) {
    const path = guidePath(block.file);
    const text = await readFile(path, 'utf8');
    await writeFile(path, writeBlock(text, block.name, block.render()));
    files.push(path);
  }
  const prettier = spawnSync(
    join(root, 'node_modules/.bin/prettier'),
    ['--write', ...files],
    { stdio: 'inherit', timeout: 60_000 },
  );
  process.exit(prettier.status ?? 1);
}

if (import.meta.main) await main();
