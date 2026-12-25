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

/**
 * What each page of Settings holds, by its address. A new page fails the
 * guide test until it has a line here, so the guide names every page.
 */
export const settingsPageContents: Readonly<Record<string, string>> = {
  account:
    'change your name, see your storage, choose usage analytics, or delete your account.',
  billing: 'see your plan, change it, or find your invoices.',
  devices: 'see where you are signed in, and sign out a device.',
  'api-keys-apps':
    'make an API key, see and undo what an AI agent changed, disconnect it, or see the folders that agents can only read.',
  general: 'choose what opens first, and set your time zone.',
  appearance: 'choose light or dark, a theme, and the spelling check.',
  tasks: 'show to-dos from all workspaces, and set the automatic reminder.',
  notifications: 'choose where reminders arrive.',
  offline: 'choose if this device keeps pictures and older versions.',
  members: 'invite people to the open workspace, and change what they can do.',
  'daily-notes': 'choose the folder, the name and the template of daily notes.',
  templates: 'choose the folder for your templates.',
  'export-import': 'download the open workspace, or bring in notes.',
  accounts: 'choose who can sign up, invite people, and manage accounts.',
  mail: 'connect the mail server.',
  legal: 'write the terms and the privacy notice of the server.',
  reports: 'read the reports about published links.',
};

const settingsGroupTitles: Readonly<Record<string, string>> = {
  Security: 'Account and security',
  Administration: 'Administration (only for administrators)',
};

/** Every page of Settings below its group, in the order of its sidebar. */
export function settingsList(): string {
  const groups = Map.groupBy(settingsPages, (page) => page.group);
  return [...groups]
    .map(([group, pages]) =>
      [
        `## ${settingsGroupTitles[group] ?? group}`,
        pages
          .map((page) => {
            const contents = settingsPageContents[page.path];
            if (contents === undefined)
              throw new Error(
                `Add the Settings page ${page.path} to settingsPageContents.`,
              );
            return `- **${page.title}:** ${contents}`;
          })
          .join('\n'),
      ].join('\n\n'),
    )
    .join('\n\n');
}

/**
 * What each MCP tool does, in words for a person. The agent reads the longer
 * description and the inputs from the server. A new tool fails the guide test
 * until it has a line here.
 */
export const mcpToolContents: Readonly<Record<string, string>> = {
  list_workspaces: 'list your workspaces.',
  list_notes:
    'list notes, the notes of one tag, templates, pictures, or what is in Trash.',
  read_note: 'read a note, one section of it, or an older version.',
  read_notes: 'read many notes or sections at one time, or only the headings.',
  search_notes: 'find notes by name or by text.',
  list_tags: 'list the tags in your notes, with the number of notes of each.',
  list_backlinks: 'list the notes that link to a note.',
  list_note_history: 'list the older versions of a note.',
  create_note: 'make a note, a copy, a note from a template, or a daily note.',
  edit_note: 'change a note, or restore an older version.',
  move_note: 'move a note or change its name.',
  move_note_to_trash: 'move a note to Trash.',
  delete_note: 'move notes to Trash, or restore them.',
  append_to_note: 'add text at the end of a note or a section.',
  patch_note: 'make many small changes to a note at one time.',
  list_tasks: 'list or find to-dos.',
  create_task: 'add a to-do, with a date, a repeat and reminders.',
  update_task: 'change a to-do or its reminders.',
  complete_task: 'complete a to-do, or open it again.',
  delete_task: 'move a to-do to Trash, or restore it.',
  list_changes: 'list what changed in notes and to-dos.',
  list_published_links: 'list your published links.',
  revoke_published_link: 'stop a published link.',
};

const mcpAccessTitles = new Map([
  ['notes:read', 'With read access to notes'],
  ['notes:write', 'With read and write access to notes'],
  ['tasks:read', 'With read access to to-dos'],
  ['tasks:write', 'With read and write access to to-dos'],
  ['notes:read tasks:read', 'With access to notes or to-dos'],
]);

/** Every MCP tool below the access that it needs. */
export function mcpToolList(): string {
  const groups = Map.groupBy(createMcpTools(), (tool) =>
    [tool.scope, tool.alternativeReadScope]
      .filter((scope) => scope !== undefined)
      .join(' '),
  );
  return [...groups]
    .map(([access, tools]) => {
      const title = mcpAccessTitles.get(access);
      if (title === undefined)
        throw new Error(`Add the access ${access} to mcpAccessTitles.`);
      return [
        `### ${title}`,
        tools
          .map(({ definition }) => {
            const contents = mcpToolContents[definition.name];
            if (contents === undefined)
              throw new Error(
                `Add the MCP tool ${definition.name} to mcpToolContents.`,
              );
            return `- \`${definition.name}\`: ${contents}`;
          })
          .join('\n'),
      ].join('\n\n');
    })
    .join('\n\n');
}

export const guideBlocks: readonly GuideBlock[] = [
  { file: 'settings.md', name: 'settings-pages', render: settingsList },
  { file: 'mcp-tools.md', name: 'mcp-tools', render: mcpToolList },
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

/** The words of a block, so the line breaks of Prettier do not count. */
export function blockWords(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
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
